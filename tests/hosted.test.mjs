import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileCatalog} from '../src/catalog.mjs';
import {definitions, foundationSql} from '../src/foundation.mjs';
import {snapshot, makePlan} from '../src/snapshot.mjs';
import {applyPlan} from '../src/apply.mjs';
import {marker, stamp, scopeFor} from '../src/ownership.mjs';
import {main} from '../bin/sourcemedium-metabase.mjs';
import {rows, paidRows, tables, foundationTables, options, fakeMetabase, documented} from './fixtures.mjs';
import {LIVE_TABLE, liveReaders} from '../foundation/live.mjs';

// Hosted installs pass an ownership map (options.ownership; null before the first apply).
const sql = foundationSql();
const define = (data = rows, synced = tables, settings = options) => ({
  ...definitions(compileCatalog(data, synced, settings.dataset, documented(synced)), synced, sql, settings), unsupported: []});
const full = () => define([...rows, ...paidRows], foundationTables);
const writes = calls => calls.filter(c => c.method !== 'GET');
const adminUrl = 'https://urchin-staging.sourcemedium.com/app/73f7a415-ec34-4da1-a122-4365d912b474/dashboard';
const hosted = ownership => ({...options, ownership, adminUrl});
const changed = actions => actions.filter(a => a.action !== 'unchanged');
async function plan(m, d, ownership = null) {
  const state = await snapshot(m.api, hosted(ownership), d.nodes);
  return {state, plan: makePlan(d, state, hosted(ownership))};
}
// Plan, then apply with the map the plan saved, as the CLI does. Returns the map apply records.
async function install(m, d, ownership = null) {
  const {state, plan: reviewed} = await plan(m, d, ownership);
  return (await applyPlan(m.api, d, hosted(state.ownership), reviewed)).ownership;
}
// A customer's copy, as Metabase duplicates it: the description, ownership line included, comes along.
function copy(m, store, id, changes = {}) {
  const copied = {...structuredClone(m[store].get(id)), id: 5000 + m[store].size, entity_id: `copy-${m[store].size}`,
    creator_id: 2, collection_id: 3, ...changes};
  m[store].set(copied.id, copied);
  return copied.id;
}
const marked = m => [...m.collections.values(), ...m.cards.values(), ...m.dashboards.values(), ...m.snippets.values()]
  .filter(o => marker(o.description)).map(o => marker(o.description).key).sort();

test('only hosted dashboards get one admin link per populated tab, including untabbed views', async () => {
  const m = fakeMetabase();
  // An older hosted install has the same layout as a customer-run install.
  const previous = await install(m, full());
  const before = structuredClone(m.dashboards);
  const d = define([...rows, ...paidRows], foundationTables, hosted(previous));
  const updates = changed((await plan(m, d, previous)).plan.actions);
  assert.equal(updates.length, before.size);
  assert.ok(updates.every(a => a.kind === 'dashboard' && a.action === 'update'));
  const map = await install(m, d, previous);
  for (const [id, dashboard] of m.dashboards) {
    const links = dashboard.dashcards.filter(c => c.card_id === null);
    const tabs = dashboard.tabs.length ? dashboard.tabs.map(t => t.id) : [null];
    assert.deepEqual(links.map(c => c.dashboard_tab_id), tabs);
    for (const link of links) {
      assert.equal(link.visualization_settings.virtual_card.display, 'text');
      assert.equal(link.visualization_settings.text, `**[Open SourceMedium Admin ↗](${adminUrl})**`);
      assert.equal(link.visualization_settings['dashcard.background'], false);
      assert.deepEqual([link.row, link.size_y, link.parameter_mappings], [0, 1, []]);
    }
    assert.deepEqual(dashboard.dashcards.filter(c => c.card_id !== null),
      before.get(id).dashcards.map(c => ({...c, row: c.row + 1})));
  }
  assert.deepEqual(changed((await plan(m, d, map)).plan.actions), []);
});

test('hosted refresh preserves distinct admin placements and respects edits to their text', async () => {
  const m = fakeMetabase();
  const d = define([...rows, ...paidRows], foundationTables, hosted(null));
  const map = await install(m, d);
  const node = d.nodes.find(n => n.key === 'dashboard:foundation');
  const id = map.objects[node.key].id;
  const links = () => m.dashboards.get(id).dashcards.filter(c => c.card_id === null);
  const original = links().map(c => c.id);
  assert.ok(original.length > 1);
  node.layout.description += ' Updated description.';
  const refreshed = await install(m, d, map);
  assert.deepEqual(links().map(c => c.id), original);
  const dashcards = structuredClone(m.dashboards.get(id).dashcards);
  dashcards.find(c => c.card_id === null).visualization_settings.text = 'Our own link';
  await m.api('PUT', '/api/dashboard/' + id, {dashcards});
  const {plan: reviewed} = await plan(m, d, refreshed);
  assert.equal(reviewed.actions.find(a => a.key === node.key).action, 'conflict');
});

test('a plan says whether each unsupported item is left-out content or a refused metric', async () => {
  const m = fakeMetabase();
  const d = {...define(), unavailable: [{name: 'A question', reason: 'A missing table.'}],
    unsupported: [{name: 'a_metric', reason: 'Alias; use another.'}]};
  const {plan: reviewed} = await plan(m, d);
  assert.deepEqual(reviewed.unsupported, [
    {name: 'A question', reason: 'A missing table.', kind: 'content'},
    {name: 'a_metric', reason: 'Alias; use another.', kind: 'metric'},
  ]);
});

test('a customer copy of a managed question blocks a discovered install, never a recorded one', async () => {
  const d = full();
  // The 2026-10-30 baseline: discovering ownership lines finds the copy as a second claim.
  const discovered = fakeMetabase();
  const installed = await applyPlan(discovered.api, d, options, makePlan(d, await snapshot(discovered.api, options, d.nodes), options));
  copy(discovered, 'cards', installed.ids['question:kpis']);
  const baseline = makePlan(d, await snapshot(discovered.api, options, d.nodes), options);
  assert.equal(baseline.actions.find(a => a.key === 'question:kpis').reason, 'Duplicate managed identities; preserved.');
  assert.deepEqual(baseline.actions.filter(a => a.kind === 'dashboard' && a.action === 'blocked').map(a => a.key),
    ['dashboard:summary', 'dashboard:stores', 'dashboard:start', 'dashboard:foundation']);

  const m = fakeMetabase();
  const map = await install(m, d);
  const kpis = map.objects['question:kpis'].id;
  const summary = map.objects['dashboard:summary'].id;
  m.collections.set(50, {id: 50, name: 'Personal collection', description: null, parent_id: null, personal_owner_id: 2});
  const line = marker(m.cards.get(kpis).description);
  const copies = [copy(m, 'cards', kpis), copy(m, 'cards', kpis, {collection_id: 50, name: 'My KPIs'}),
    copy(m, 'cards', kpis, {description: stamp('Edited copy.', {...line, content: '0'.repeat(64)})})];
  const dashboardCopy = copy(m, 'dashboards', summary, {name: 'Our summary'});
  const before = structuredClone([...copies.map(id => m.cards.get(id)), m.dashboards.get(dashboardCopy)]);
  const {plan: unchanged} = await plan(m, d, map);
  assert.deepEqual(changed(unchanged.actions), []);

  // A new definition updates the original; every copy keeps its own content.
  const next = {...d, nodes: d.nodes.map(n => n.key === 'question:kpis' ?
    {...n, body: ids => ({...n.body(ids), description: 'Updated by SourceMedium.'})} : n)};
  const {plan: refresh} = await plan(m, next, map);
  assert.deepEqual(changed(refresh.actions).map(a => [a.key, a.action, a.id]), [['question:kpis', 'update', kpis]]);
  const refreshed = await applyPlan(m.api, next, hosted(map), refresh);
  assert.equal(refreshed.ownership, map);
  assert.match(m.cards.get(kpis).description, /^Updated by SourceMedium\./);
  assert.deepEqual([...copies.map(id => m.cards.get(id)), m.dashboards.get(dashboardCopy)], before);
  assert.deepEqual(changed((await plan(m, next, map)).plan.actions), []);
});

test('a recorded original that was moved, edited or archived stays a conflict beside its copies', async () => {
  for (const edit of [c => {c.collection_id = 3;}, c => {c.name = 'Renamed';}, c => {c.archived = true;}]) {
    const m = fakeMetabase(); const d = define();
    const map = await install(m, d);
    const id = map.objects['question:kpis'].id;
    copy(m, 'cards', id);
    edit(m.cards.get(id));
    const before = structuredClone(m.cards.get(id));
    const {plan: reviewed} = await plan(m, d, map);
    assert.deepEqual(changed(reviewed.actions).map(a => [a.key, a.action, a.id]),
      [['question:kpis', 'conflict', id], ...['dashboard:summary', 'dashboard:start', 'dashboard:foundation'].map(key => [key, 'blocked', map.objects[key].id])]);
    await applyPlan(m.api, d, hosted(map), reviewed);
    assert.deepEqual(m.cards.get(id), before);
  }
});

test('an interrupted first install resumes from what the installer created, recorded before apply', async () => {
  const m = fakeMetabase(); const d = define();
  let finished = 0;
  m.failWhen((method, path, body) => method === 'PUT' && /^\/api\/card\/\d+$/.test(path) &&
    body?.description?.includes('"pending":false') && ++finished === 3);
  await assert.rejects(install(m, d), /transport failure/);
  m.failWhen(null);
  const created = marked(m);
  const {state, plan: resumed} = await plan(m, d);
  assert.deepEqual([...state.recovered].sort(), created);
  assert.equal(state.ownership.revision, 1);
  assert.equal(resumed.ownership.revision, 1);
  assert.equal(resumed.actions.filter(a => a.action === 'resume').length, 1);
  assert.ok(!resumed.actions.some(a => ['conflict', 'blocked'].includes(a.action)));
  const map = (await applyPlan(m.api, d, hosted(state.ownership), resumed)).ownership;
  assert.equal(map.revision, 2);
  assert.deepEqual(changed((await plan(m, d, map)).plan.actions), []);
  const names = [...m.cards.values()].map(c => c.name);
  assert.equal(new Set(names).size, names.length);
});

test('recovery adopts one installer-created claim only, and never a customer\'s', async () => {
  const interrupted = async () => {
    const m = fakeMetabase(); const d = define();
    let finished = 0;
    m.failWhen((method, path, body) => method === 'PUT' && /^\/api\/card\/\d+$/.test(path) &&
      body?.description?.includes('"pending":false') && ++finished === 3);
    await assert.rejects(install(m, d), /transport failure/);
    m.failWhen(null);
    const card = [...m.cards.values()].find(c => marker(c.description) && !marker(c.description).pending);
    return {m, d, card, key: marker(card.description).key};
  };
  for (const tamper of [
    // Two objects in the managed collection claim the key.
    (m, card) => copy(m, 'cards', card.id, {creator_id: 1, collection_id: card.collection_id}),
    // Another Metabase user created the claim.
    (m, card) => { card.creator_id = 2; },
  ]) {
    const {m, d, card, key} = await interrupted();
    tamper(m, card);
    const {state, plan: reviewed} = await plan(m, d);
    assert.ok(!state.recovered.includes(key));
    assert.equal(reviewed.actions.find(a => a.key === key).action, 'conflict');
    const before = structuredClone(m.cards.get(card.id));
    const start = m.calls.length;
    await applyPlan(m.api, d, hosted(state.ownership), reviewed);
    assert.ok(!writes(m.calls.slice(start)).some(c => c.path.startsWith(`/api/card/${card.id}`)));
    assert.deepEqual(m.cards.get(card.id), before);
  }

  // A snippet a customer named like one a later template adds is never adopted or overwritten.
  const m = fakeMetabase();
  const retiredFirst = define(rows.filter(r => r.metric_name !== 'new_customer_order_count_summary'));
  const map = await install(m, retiredFirst);
  const d = define();
  const name = d.nodes.find(n => n.key === 'snippet:new_customer_order_count_summary').body(new Map()).name;
  m.snippets.set(7000, {id: 7000, name, content: 'customer SQL', description: null, creator_id: 2});
  const {state, plan: reviewed} = await plan(m, d, map);
  assert.ok(!state.recovered.includes('snippet:new_customer_order_count_summary'));
  assert.equal(reviewed.actions.find(a => a.key === 'snippet:new_customer_order_count_summary').action, 'conflict');
  assert.equal(reviewed.actions.find(a => a.key === 'metric:new_customer_order_count_summary').action, 'create');
});

test('a lost map is rebuilt from the managed collection, never from customer copies', async () => {
  const m = fakeMetabase(); const d = define();
  const map = await install(m, d);
  copy(m, 'cards', map.objects['question:kpis'].id);
  copy(m, 'dashboards', map.objects['dashboard:summary'].id);
  const {state, plan: reviewed} = await plan(m, d);
  assert.deepEqual(state.ownership.objects, map.objects);
  assert.deepEqual(changed(reviewed.actions), []);
});

test('a recorded object that no longer exists is reported, not recreated', async () => {
  const m = fakeMetabase(); const d = define();
  const map = await install(m, d);
  const id = map.objects['question:kpis'].id;
  m.cards.delete(id);
  copy(m, 'cards', [...m.cards.keys()][0]);
  const {plan: reviewed} = await plan(m, d, map);
  const action = reviewed.actions.find(a => a.key === 'question:kpis');
  assert.equal(action.action, 'conflict');
  assert.match(action.reason, /no longer exists/);
  assert.ok(!reviewed.actions.some(a => a.action === 'create'));
  const result = await applyPlan(m.api, d, hosted(map), reviewed);
  assert.deepEqual(result.ownership.objects['question:kpis'], {kind: 'card', id});
});

test('a snapshot reads objects a few at a time and plans as if it read them in order', async () => {
  const m = fakeMetabase(); const d = define();
  const map = await install(m, d);
  // A round trip of varying length, so reads overlap and later ones can finish first.
  const object = /^\/api\/(card|dashboard|collection|native-query-snippet|metric)\/\d+/;
  let inFlight = 0, peak = 0, started = 0;
  const remote = async (method, path, body) => {
    if (!object.test(path)) return m.api(method, path, body);
    inFlight++; peak = Math.max(peak, inFlight); started++;
    try {
      await new Promise(resolve => setTimeout(resolve, started % 3));
      return await m.api(method, path, body);
    } finally { inFlight--; }
  };
  for (const settings of [hosted(map), options]) {
    const instant = await snapshot(m.api, settings, d.nodes);
    peak = 0;
    const overlapped = await snapshot(remote, settings, d.nodes);
    assert.equal(peak, 4);
    assert.deepEqual([...overlapped.owned.keys()], [...instant.owned.keys()]);
    assert.deepEqual(makePlan(d, overlapped, settings), makePlan(d, instant, settings));
  }
  // A failed read starts no further read and leaves none in flight; a deleted object is still reported.
  const objects = Object.values(map.objects).length;
  m.cards.delete(map.objects['question:kpis'].id);
  assert.equal(makePlan(d, await snapshot(remote, hosted(map), d.nodes), hosted(map)).actions
    .find(a => a.key === 'question:kpis').action, 'conflict');
  // The first object read after the collection, so most reads are still to start.
  const [, [, first]] = Object.entries(map.objects);
  const kinds = {card: 'card', dashboard: 'dashboard', snippet: 'native-query-snippet'};
  m.failWhen((method, path) => path.split('?')[0] === `/api/${kinds[first.kind]}/${first.id}`);
  started = 0;
  await assert.rejects(snapshot(remote, hosted(map), d.nodes), /Simulated transport failure/);
  assert.equal(inFlight, 0);
  assert.ok(started < objects, `${started} reads of ${objects}`);
});

// A template release's refresh (SM_METABASE_INCREMENTAL=1): settled questions planned from their lines.
const release = ownership => ({...hosted(ownership), incremental: true});
const paths = {collection: 'collection', card: 'card', dashboard: 'dashboard', snippet: 'native-query-snippet'};
// The recorded keys a snapshot read one by one, from the calls it made.
async function readsOf(m, d, settings) {
  const from = m.calls.length;
  const state = await snapshot(m.api, settings, d.nodes);
  const keys = new Map(Object.entries(settings.ownership.objects).map(([key, {kind, id}]) => [`/api/${paths[kind]}/${id}`, key]));
  const read = m.calls.slice(from).filter(c => c.method === 'GET').map(c => keys.get(c.path.split('?')[0])).filter(Boolean);
  return {plan: makePlan(d, state, settings), read: [...new Set(read)].sort()};
}
const redefine = (d, key, change) => ({...d, nodes: d.nodes.map(n => n.key === key ? change(n) : n)});

test('a release refresh reads only what it may change, and plans and installs as a full read does', async () => {
  let d = full();
  const [reference, quick] = [fakeMetabase(), fakeMetabase()];
  const map = await install(reference, d);
  assert.deepEqual(await install(quick, d), map);
  const dashboards = Object.keys(map.objects).filter(key => key.startsWith('dashboard:'));
  const placed = key => d.nodes.find(n => n.key === key).dependencies.filter(k => map.objects[k]?.kind === 'card');
  const steps = [
    ['no change', d => d, []],
    ['a question', d => redefine(d, 'question:kpis', n => ({...n, body: ids => ({...n.body(ids), description: 'Updated by SourceMedium.'})})), ['question:kpis']],
    ['a metric', d => redefine(d, 'metric:order_net_revenue_summary', n => ({...n, dimensions: [...n.dimensions].reverse()})), ['metric:order_net_revenue_summary']],
    // A dashboard it writes maps its filters to each of its questions.
    ['a dashboard', d => { d.nodes.find(n => n.key === 'dashboard:summary').layout.description += ' Updated.'; return d; }, placed('dashboard:summary')],
  ];
  for (const [name, change, redefined] of steps) {
    d = change(d);
    const expected = await readsOf(reference, d, hosted(map));
    const actual = await readsOf(quick, d, release(map));
    assert.deepEqual(actual.plan, expected.plan, name);
    assert.deepEqual(actual.read, [...new Set(['collection:foundation', ...dashboards, ...redefined])].sort(), name);
    assert.ok(actual.read.length < expected.read.length / 2, name);
    await applyPlan(reference.api, d, hosted(map), expected.plan);
    await applyPlan(quick.api, d, release(map), actual.plan);
    for (const store of ['cards', 'dashboards', 'snippets', 'collections', 'dimensions']) {
      assert.deepEqual([...quick[store]], [...reference[store]], `${name}: ${store}`);
    }
    assert.deepEqual(changed((await readsOf(quick, d, release(map))).plan.actions), [], name);
  }
});

test('a release refresh reads anything Live, archived, incomplete or missing, and leaves other edits to verification', async () => {
  const synced = [...tables, {name: 'dim_stores', schema: options.dataset, fields: ['sm_store_id', 'store_name'].map((name, id) => ({name, id}))},
    {name: LIVE_TABLE, schema: options.dataset, fields: liveReaders.columns.map((field, id) => ({...field, id}))}];
  const settings = {...options, live: {ready: true}};
  const d = define(rows, synced, settings);
  const both = async (m, map) => [await readsOf(m, d, {...hosted(map), live: settings.live}), await readsOf(m, d, {...release(map), live: settings.live})];
  const m = fakeMetabase();
  const map = (await applyPlan(m.api, d, {...hosted(null), live: settings.live},
    makePlan(d, await snapshot(m.api, {...hosted(null), live: settings.live}, d.nodes), {...hosted(null), live: settings.live}))).ownership;
  const liveKeys = Object.keys(map.objects).filter(key => key.startsWith('question:live_'));
  assert.ok(liveKeys.length);
  let [expected, actual] = await both(m, map);
  assert.deepEqual(actual.plan, expected.plan);
  assert.ok(liveKeys.every(key => actual.read.includes(key)));

  const kpis = map.objects['question:kpis'].id;
  const line = marker(m.cards.get(kpis).description);
  for (const [name, edit, action] of [
    ['archived', card => { card.archived = true; }, 'conflict'],
    ['incomplete', card => { card.description = stamp('Partly written.', {...line, pending: true}); }, 'conflict'],
    ['missing', () => m.cards.delete(kpis), 'conflict'],
  ]) {
    const before = structuredClone(m.cards.get(kpis));
    edit(m.cards.get(kpis));
    [expected, actual] = await both(m, map);
    assert.deepEqual(actual.plan, expected.plan, name);
    assert.equal(actual.plan.actions.find(a => a.key === 'question:kpis').action, action, name);
    assert.ok(actual.read.includes('question:kpis'), name);
    m.cards.set(kpis, before);
  }

  // A redefined model the customer edited is read and holds back everything built on it.
  const model = d.nodes.find(n => n.key === 'model:rpt_executive_summary_daily');
  const redefined = redefine(d, model.key, n => ({...n, body: ids => ({...n.body(ids), description: 'Redefined.'})}));
  const modelCard = m.cards.get(map.objects[model.key].id);
  const named = modelCard.name;
  modelCard.name = 'Customer renamed';
  const planOf = async mode => {
    const withLive = {...mode, live: settings.live};
    return makePlan(redefined, await snapshot(m.api, withLive, redefined.nodes), withLive);
  };
  const held = await planOf(release(map));
  assert.deepEqual(held, await planOf(hosted(map)));
  assert.equal(held.actions.find(a => a.key === model.key).action, 'conflict');
  assert.ok(held.actions.filter(a => a.action === 'blocked').length > 10, JSON.stringify(changed(held.actions).map(a => a.key)));
  modelCard.name = named;

  // A customer's edit to a question the release leaves alone holds no release back; the full
  // read the daily verification makes still reports it.
  m.cards.get(kpis).name = 'Renamed';
  [expected, actual] = await both(m, map);
  assert.deepEqual(changed(expected.plan.actions).map(a => [a.key, a.action]),
    [['question:kpis', 'conflict'], ...['dashboard:summary', 'dashboard:start', 'dashboard:foundation'].map(key => [key, 'blocked'])]);
  assert.deepEqual(changed(actual.plan.actions), []);
  assert.ok(!actual.read.includes('question:kpis'));
  const from = m.calls.length;
  await applyPlan(m.api, d, {...release(map), live: settings.live}, actual.plan);
  assert.deepEqual(writes(m.calls.slice(from)), []);
  assert.equal(m.cards.get(kpis).name, 'Renamed');
});

test('a changed, foreign or invalid ownership map is refused before any write', async () => {
  const m = fakeMetabase(); const d = define();
  const map = await install(m, d);
  const {plan: reviewed} = await plan(m, d, map);
  const start = m.calls.length;
  await assert.rejects(applyPlan(m.api, d, hosted({...map, revision: map.revision + 1}), reviewed), /stale or modified/);
  await assert.rejects(plan(m, d, {...map, scope: scopeFor({...options, collection: 4})}), /belongs to another/);
  const kpis = map.objects['question:kpis'];
  for (const invalid of [{...map, format: 2}, {...map, revision: -1}, {...map, objects: []}, {...map, objects: undefined},
    {...map, objects: {...map.objects, 'question:other': kpis}}, {...map, objects: {...map.objects, 'question:kpis': {kind: 'table', id: 1}}}]) {
    await assert.rejects(plan(m, d, invalid), /ownership map is invalid/);
  }
  await assert.rejects(plan(m, d, {...map, objects: {'question:kpis': kpis}}), /not its collection/);
  assert.equal(writes(m.calls.slice(start)).length, 0);
});

// main() against the fake Metabase, as the hosted provisioner runs it.
async function cli(m, folder, extra, env = {}) {
  const answer = objects => {
    const names = Object.keys(objects[0] ?? {});
    return {status: 'completed', data: {cols: names.map(name => ({name})), rows: objects.map(o => names.map(n => o[n] ?? null)), rows_truncated: false}};
  };
  const api = async (method, path, body) => {
    if (path === '/api/database/1/metadata') return {tables: foundationTables};
    if (path !== '/api/dataset') return m.api(method, path, body);
    if (body.native.query.includes('dim_semantic_metric_catalog')) return answer([...rows, ...paidRows]);
    return answer(documented(foundationTables).map(t => ({...t, columns: JSON.stringify(t.columns)})));
  };
  const original = {fetch: globalThis.fetch, log: console.log};
  try {
    globalThis.fetch = async (url, init) => {
      try {
        return new Response(JSON.stringify(await api(init.method, url.slice(options.url.length),
          init.body === undefined ? undefined : JSON.parse(init.body))) ?? '');
      } catch (error) { if (error.status) return new Response('', {status: error.status}); throw error; }
    };
    console.log = () => {};
    await main(['--url', options.url, '--database-id', '1', '--collection-id', '3', '--dataset', options.dataset,
      '--metadata-dataset', options.metadataDataset, '--store', 'store-a', '--api-key-file', join(folder, 'token'), ...extra], env);
  } finally { globalThis.fetch = original.fetch; console.log = original.log; }
}

test('the CLI saves the map apply records, and plans unchanged from it beside a customer copy', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'sm-metabase-hosted-test-'));
  const [planFile, mapFile] = ['plan.json', 'ownership.json'].map(f => join(folder, f));
  const m = fakeMetabase();
  try {
    await writeFile(join(folder, 'token'), 'private-test-token');
    await cli(m, folder, ['--ownership-map', mapFile, '--plan', planFile]);
    await assert.rejects(readFile(mapFile), {code: 'ENOENT'});
    assert.equal(JSON.parse(await readFile(planFile, 'utf8')).ownership.revision, 0);
    await cli(m, folder, ['--ownership-map', mapFile, '--apply', planFile]);
    const map = JSON.parse(await readFile(mapFile, 'utf8'));
    assert.equal(map.revision, 1);
    const link = () => m.dashboards.get(map.objects['dashboard:foundation'].id).dashcards.find(c => c.card_id === null);
    assert.equal(link().visualization_settings.text, '**[Open SourceMedium Admin ↗](https://urchin.sourcemedium.com/app)**');
    copy(m, 'cards', map.objects['question:kpis'].id);
    await cli(m, folder, ['--ownership-map', mapFile, '--plan', planFile]);
    assert.deepEqual(changed(JSON.parse(await readFile(planFile, 'utf8')).actions), []);
    assert.deepEqual(JSON.parse(await readFile(mapFile, 'utf8')), map);
    // Only the hosted release refresh's setting plans settled questions from their lines.
    const cardReads = async env => {
      const from = m.calls.length;
      await cli(m, folder, ['--ownership-map', mapFile, '--plan', planFile], env);
      return m.calls.slice(from).filter(c => /^\/api\/card\/\d+/.test(c.path)).length;
    };
    assert.ok(await cardReads({}) > 100);
    assert.equal(await cardReads({SM_METABASE_INCREMENTAL: '1'}), 0);
    assert.deepEqual(changed(JSON.parse(await readFile(planFile, 'utf8')).actions), []);

    const env = {SM_METABASE_ADMIN_URL: adminUrl};
    const review = ['--ownership-map', mapFile, '--plan', planFile];
    const apply = ['--ownership-map', mapFile, '--apply', planFile];
    await assert.rejects(cli(m, folder, review, {SM_METABASE_ADMIN_URL: 'https://other.example/app'}), /SourceMedium admin/);
    await cli(m, folder, review, env);
    await assert.rejects(cli(m, folder, apply), /stale or modified/);
    await cli(m, folder, apply, env);
    assert.equal(link().visualization_settings.text, `**[Open SourceMedium Admin ↗](${adminUrl})**`);
    const demo = {...env, SM_METABASE_PUBLIC_DEMO: '1'};
    await cli(m, folder, review, demo);
    await assert.rejects(cli(m, folder, apply, env), /stale or modified/);
    await cli(m, folder, apply, demo);
    const dashboard = m.dashboards.get(map.objects['dashboard:foundation'].id);
    for (const [name, hasOrders] of [['Overview', true], ['Business review', true], ['Inventory', false]]) {
      const tab = dashboard.tabs.find(t => t.name === name);
      const cards = dashboard.dashcards.filter(c => c.dashboard_tab_id === tab.id);
      const header = cards.find(c => c.card_id === null);
      assert.equal(header.visualization_settings.text.includes('DemoCo scales summary order counts'), hasOrders, name);
      assert.equal(header.size_y, hasOrders ? 2 : 1);
      assert.equal(Math.min(...cards.filter(c => c.card_id !== null).map(c => c.row)), header.size_y);
    }
    await assert.rejects(cli(m, folder, ['--ownership-map', join(folder, 'token'), '--plan', planFile]), /separate file/);
    await assert.rejects(cli(m, folder, ['--ownership-map', planFile, '--plan', planFile]), /separate file/);
  } finally { await rm(folder, {recursive: true}); }
});
