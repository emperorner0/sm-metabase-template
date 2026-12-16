import {execFileSync, spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {openSync, rmSync} from 'node:fs';
import {copyFile, mkdir, mkdtemp, rename, writeFile, access} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import {seed} from './seed.mjs';
import {warehouseRows} from './bq-rows.mjs';
import {settingsFrom} from '../installed-sql.mjs';
import {questions} from '../../foundation/questions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
/** Defaults for --bq: each query's billed-bytes cap and the most rows a card shows. */
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_ROWS = 2000;
/** Metabase's JVM heap in the native runtime; it otherwise takes a quarter of memory. */
const NATIVE_HEAP = '-Xmx1536m';
const STARTUP_MS = 240000;
/** How long cleanup waits for Metabase to stop, and how often it looks. */
const STOP_MS = 20000;
const STOP_POLL_MS = 100;
const {values} = parseArgs({options: {out: {type: 'string'}, routes: {type: 'string'},
  viewport: {type: 'string', default: 'all'}, theme: {type: 'string', default: 'all'},
  // Native runtime: a Java 21 and the Metabase jar on loopback, with a throwaway native PostgreSQL.
  runtime: {type: 'string', default: 'docker'}, 'metabase-jar': {type: 'string'}, java: {type: 'string', default: 'java'},
  'pg-bin': {type: 'string', default: ''}, chrome: {type: 'boolean', default: false},
  // Warehouse rows: each card's installed SQL run read-only through your bq login (bq-rows.mjs).
  bq: {type: 'boolean', default: false}, project: {type: 'string'}, dataset: {type: 'string'},
  'metadata-dataset': {type: 'string', default: 'sm_metadata'}, 'experimental-dataset': {type: 'string', default: 'sm_experimental'},
  store: {type: 'string'}, from: {type: 'string'}, to: {type: 'string'}, channel: {type: 'string', default: ''},
  'as-of-month': {type: 'string', default: ''}, set: {type: 'string', multiple: true, default: []},
  'max-bytes': {type: 'string', default: String(MAX_BYTES)}, 'max-rows': {type: 'string', default: String(MAX_ROWS)},
  only: {type: 'string', default: ''},
}});
if (!values.out) throw new Error('Pass --out <new packet directory>.');
if (!['docker', 'native'].includes(values.runtime)) throw new Error('--runtime is docker or native.');
if (values.runtime === 'native' && !values['metabase-jar']) throw new Error('--runtime native needs --metabase-jar <metabase 0.65.3 jar>.');
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
if (values.bq && (!values.project || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(values.dataset ?? '') || !values.store
    || !isoDay.test(values.from ?? '') || !isoDay.test(values.to ?? '')))
  throw new Error('--bq needs --project, --dataset, --store, --from YYYY-MM-DD and --to YYYY-MM-DD.');
const select = (value, choices) => {
  if (value === 'all') return choices;
  if (!choices.includes(value)) throw new Error('Choose one of ' + choices.join(', ') + ' or all.');
  return [value];
};
const themes = select(values.theme, ['light', 'dark']);
const viewports = select(values.viewport, ['desktop', 'mobile']);
const out = resolve(values.out);
if (await access(out).then(() => true, () => false)) throw new Error('Output already exists.');
await mkdir(dirname(out), {recursive: true});
const run = (cmd, args) => execFileSync(cmd, args, {cwd: root, encoding: 'utf8'}).trim();
const git = (...args) => run('git', args);
const manifest = {v: 1, repo: 'sm-metabase-template', sha: git('rev-parse', 'HEAD'),
  dirty: Boolean(git('status', '--porcelain')), register: 'product', items: []};
const name = 'foundation-capture-' + randomUUID();
let container, warehouse, browser, metabase, work, pgData;
const pg = tool => values['pg-bin'] ? join(values['pg-bin'], tool) : tool;
const staging = await mkdtemp(join(dirname(out), '.foundation-packet-'));
// Node cannot await cleanup during exit. Attempt every owned resource even when
// one has already disappeared. The staging and work directories are also removed on signals.
process.once('exit', () => {
  for (const id of [warehouse, container].filter(Boolean)) {
    try { run('docker', ['stop', '-t', '2', id]); }
    catch { console.error('Could not stop capture container ' + id); process.exitCode = 1; }
  }
  // The JVM writes its application database as it stops: wait for it before removing the work directory.
  if (metabase && metabase.exitCode === null && !stopped(metabase.pid, 'SIGTERM')) stopped(metabase.pid, 'SIGKILL');
  if (pgData) {
    try { execFileSync(pg('pg_ctl'), ['-D', pgData, '-m', 'fast', '-w', 'stop'], {stdio: 'ignore'}); }
    catch { console.error('Could not stop the capture PostgreSQL in ' + pgData); process.exitCode = 1; }
  }
  rmSync(staging, {recursive: true, force: true});
  if (work) rmSync(work, {recursive: true, force: true});
});
process.once('SIGINT', () => process.exit(130));
process.once('SIGTERM', () => process.exit(143));
// Closing the terminal sends SIGHUP; exit the same way so the cleanup above runs.
process.once('SIGHUP', () => process.exit(129));
/** Signals `pid` and waits up to STOP_MS for it to exit; Node's exit handler cannot await. */
function stopped(pid, signal) {
  try { process.kill(pid, signal); } catch { return true; }
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + STOP_MS; Date.now() < end;) {
    try { process.kill(pid, 0); } catch { return true; }
    Atomics.wait(pause, 0, 0, STOP_POLL_MS);
  }
  return false;
}
const freePort = () => new Promise((done, fail) => {
  const server = createServer().once('error', fail).listen(0, '127.0.0.1', () => {
    const {port} = server.address();
    server.close(() => done(port));
  });
});

/** Metabase in Docker with PostgreSQL in its network namespace, as CI runs it. */
async function startDocker(password) {
  container = run('docker', ['run', '--rm', '-d', '--name', name, '-p', '127.0.0.1::3000',
    '-e', 'MB_ANON_TRACKING_ENABLED=false', '-e', 'MB_CHECK_FOR_UPDATES=false', '-e', 'MB_ENABLE_PUBLIC_SHARING=true',
    'metabase/metabase:v0.65.3']);
  const origin = 'http://' + run('docker', ['port', container, '3000/tcp']);
  warehouse = execFileSync('docker', ['run', '--rm', '-d', '--network', 'container:' + container,
    '--tmpfs', '/var/lib/postgresql/data', '-e', 'POSTGRES_PASSWORD', 'postgres:17-alpine',
    'postgres', '-c', 'listen_addresses=127.0.0.1'], {encoding: 'utf8', env: {...process.env, POSTGRES_PASSWORD: password}}).trim();
  const sql = statement => run('docker', ['exec', warehouse, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', statement]);
  return {origin, port: 5432, sql};
}

/**
 * The Metabase jar on a Java 21 and a throwaway native PostgreSQL, both on loopback, in a
 * private temporary directory removed on exit. No container runtime.
 */
async function startNative(password) {
  work = await mkdtemp(join(tmpdir(), 'sm-mb-'));
  pgData = join(work, 'pg');
  const [port, webPort] = [await freePort(), await freePort()];
  const passwordFile = join(work, 'pgpass');
  await writeFile(passwordFile, password, {mode: 0o600});
  execFileSync(pg('initdb'), ['-D', pgData, '-U', 'postgres', '--auth-host=scram-sha-256', '--auth-local=trust',
    '--pwfile', passwordFile], {stdio: 'ignore'});
  rmSync(passwordFile);
  execFileSync(pg('pg_ctl'), ['-D', pgData, '-l', join(work, 'pg.log'), '-w', '-o',
    `-c listen_addresses=127.0.0.1 -p ${port} -k ${work}`, 'start'], {stdio: 'ignore'});
  const log = openSync(join(work, 'metabase.log'), 'a');
  metabase = spawn(values.java, [NATIVE_HEAP, '-jar', resolve(values['metabase-jar'])], {cwd: work, stdio: ['ignore', log, log],
    env: {PATH: process.env.PATH, HOME: process.env.HOME, MB_JETTY_HOST: '127.0.0.1', MB_JETTY_PORT: String(webPort),
      MB_DB_FILE: join(work, 'metabase'), MB_ANON_TRACKING_ENABLED: 'false', MB_CHECK_FOR_UPDATES: 'false',
      MB_ENABLE_PUBLIC_SHARING: 'true'}});
  // The exit handler stops it; a referenced child would keep Node from ever exiting.
  metabase.unref();
  metabase.once('exit', code => { if (code) console.error('Metabase exited with ' + code + '; see ' + join(work, 'metabase.log')); });
  const sql = statement => execFileSync(pg('psql'), ['-h', work, '-p', String(port), '-U', 'postgres', '-v', 'ON_ERROR_STOP=1',
    '-c', statement], {encoding: 'utf8'});
  return {origin: 'http://127.0.0.1:' + webPort, port, sql};
}

try {
  const password = randomUUID();
  const {origin, port, sql} = values.runtime === 'native' ? await startNative(password) : await startDocker(password);
  const deadline = Date.now() + STARTUP_MS;
  while (!(await fetch(origin + '/api/health').then(r => r.ok, () => false))) {
    if (Date.now() > deadline) throw new Error('Local Metabase startup timed out.');
    if (metabase && metabase.exitCode !== null) throw new Error('Metabase stopped during startup.');
    await new Promise(r => setTimeout(r, 1000));
  }
  sql("CREATE TABLE filter_values(day date, label text, store_id text); INSERT INTO filter_values VALUES ('2026-10-28','North shop','store-1'), ('2026-10-28','South shop','store-2')");
  let data = null;
  if (values.bq) {
    // Warehouse rows stay in memory and in the preview's database, removed on exit.
    // --only names question keys, as verify-sql.mjs takes them; the other cards keep their synthetic rows.
    const keys = new Set(values.only ? values.only.split(',') : questions.map(question => question.key));
    const unknown = [...keys].filter(key => !questions.some(question => question.key === key));
    if (unknown.length) throw new Error('Unknown question keys: ' + unknown.join(', '));
    data = await warehouseRows({keys, project: values.project, maxBytes: values['max-bytes'], maxRows: values['max-rows'],
      install: {dataset: values.dataset, metadataDataset: values['metadata-dataset'], experimentalDataset: values['experimental-dataset'],
        store: values.store, timeZone: 'UTC', hasRosterCalendar: true},
      settings: settingsFrom(values.set), asOf: values['as-of-month'] || null,
      store: values.store, channel: values.channel, from: values.from, to: values.to});
  }
  const routes = await seed(origin, password, {port, data,
    dateRange: values.bq ? values.from + '~' + values.to : undefined});
  const requested = values.routes?.split(',') || routes.map(r => r.route_id);
  if (requested.some(id => !routes.some(r => r.route_id === id))) throw new Error('Unknown route. Available: ' + routes.map(r => r.route_id).join(', '));
  browser = await chromium.launch(values.chrome ? {channel: 'chrome'} : {});
  for (const route of routes.filter(r => requested.includes(r.route_id))) {
    await mkdir(join(staging, route.route_id));
    for (const viewport of viewports) for (const theme of themes) {
      const width = viewport === 'desktop' ? 1440 : 390;
      const height = viewport === 'desktop' ? 900 : 844;
      const page = await browser.newPage({viewport: {width, height}, colorScheme: theme});
      const queryChecks = [];
      page.on('response', response => {
        const path = new URL(response.url()).pathname;
        if (!path.startsWith('/api/') || !path.includes('/card/')) return;
        queryChecks.push((async () => {
          if (!response.ok()) return path + ' returned ' + response.status();
          const result = await response.json();
          return result?.error || result?.status === 'failed' ? path + ': ' + (result.error || 'failed query') : null;
        })().catch(error => path + ': ' + error.message));
      });
      await page.route('**/*', intercepted => new URL(intercepted.request().url()).origin === origin ?
        intercepted.continue() : intercepted.abort());
      await page.goto(origin + route.path + '#theme=' + (theme === 'dark' ? 'night' : 'light'));
      const cards = page.locator('[data-testid="dashcard"]');
      await cards.first().waitFor({timeout: 45000});
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      if (await cards.count() !== route.count) throw new Error('Incorrect card count on ' + route.tab);
      const heading = page.getByText(route.title, {exact: true}).first();
      await heading.waitFor();
      const probes = await page.evaluate(() => {
        const clipped = [...document.querySelectorAll('[data-testid="dashcard"] *')].filter(el => {
          const style = getComputedStyle(el);
          return el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1
            && ['hidden','clip'].includes(style.overflowX) && style.textOverflow !== 'ellipsis'
            && style.visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
        }).slice(0, 20).map(el => el.tagName.toLowerCase() + ' ' + el.textContent.trim().slice(0, 60));
        return {page: document.documentElement.scrollWidth > document.documentElement.clientWidth, clipped};
      });
      const contentHeight = await cards.evaluateAll(nodes => Math.max(...nodes.map(node => node.getBoundingClientRect().bottom)));
      await page.setViewportSize({width, height: Math.min(4000, Math.max(height, Math.ceil(contentHeight) + 64))});
      await page.waitForTimeout(300);
      await page.waitForLoadState('networkidle');
      const queryErrors = (await Promise.all(queryChecks)).filter(Boolean);
      const failedCards = await cards.filter({hasText: /there was a problem displaying|something went wrong|cannot be displayed|group only by a time field/i}).allInnerTexts();
      const errors = [...queryErrors, ...failedCards];
      if (errors.length) throw new Error('A card failed on ' + route.tab + ': ' + errors.join(', '));
      const file = route.route_id + '/' + viewport + '-' + theme + '.png';
      await page.screenshot({path: join(staging, file), animations: 'disabled'});
      const capturedHeight = page.viewportSize().height;
      const finalBottom = await cards.evaluateAll(nodes => Math.ceil(Math.max(...nodes.map(node => node.getBoundingClientRect().bottom))));
      const capture = {height: capturedHeight, contentHeight: Math.max(capturedHeight, finalBottom), truncated: finalBottom > capturedHeight};
      manifest.items.push({route_id: route.route_id, priority: route.priority, path: route.path, viewport, theme, file,
        capture, h1: (await heading.innerText()).trim(), overflow: probes});
      console.log(file);
      await page.close();
    }
  }
  await mkdir(join(staging, 'rubric'));
  for (const doc of ['PRODUCT.md', 'DESIGN.md']) await copyFile(join(root, doc), join(staging, 'rubric', doc));
  await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await rename(staging, out);
} finally {
  await browser?.close();
}
