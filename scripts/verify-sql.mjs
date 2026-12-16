#!/usr/bin/env node
// Maintainer check: compile every installed foundation question and card variant in BigQuery,
// as an install with --store writes it, with its filters expanded the way Metabase expands
// them, using your own `bq` login.
//
//   node scripts/verify-sql.mjs --project sm-democo --dataset sm_transformed_v2 \
//     --metadata-dataset sm_metadata --experimental-dataset sm_experimental \
//     --store democo --from 2026-09-01 --to 2026-09-30 \
//     [--channel online_dtc] [--set compare=year --set country=US] [--run --max-bytes 104857600]
//
// Every other filter takes its default; optional filters without one stay unset unless
// --set gives them a value.
//
// Without --run this is a dry run: BigQuery validates names and types and reports the
// bytes each query would process, and nothing is billed. --run executes each query with
// a per-query byte cap and prints its row count. It never prints result rows.
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {questions} from '../foundation/questions.mjs';
import {foundationSql} from '../src/foundation.mjs';
import {installedQuery} from '../src/content.mjs';
import {filtersIn} from '../src/filters.mjs';

const {values} = parseArgs({options: {
  project: {type: 'string'}, dataset: {type: 'string'}, 'metadata-dataset': {type: 'string', default: 'sm_metadata'}, store: {type: 'string'},
  'experimental-dataset': {type: 'string', default: 'sm_experimental'},
  from: {type: 'string'}, to: {type: 'string'}, 'as-of-month': {type: 'string', default: ''},
  channel: {type: 'string', default: ''}, run: {type: 'boolean', default: false},
  'max-bytes': {type: 'string', default: String(100 * 1024 * 1024)}, only: {type: 'string', default: ''},
  set: {type: 'string', multiple: true, default: []},
}});
const date = /^\d{4}-\d{2}-\d{2}$/;
if (!values.project || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(values.dataset ?? '') || !values.store ||
    !date.test(values.from ?? '') || !date.test(values.to ?? '')) {
  console.error('Usage: --project P --dataset D --store S --from YYYY-MM-DD --to YYYY-MM-DD [--as-of-month YYYY-MM-01] [--run]');
  process.exit(2);
}
const literal = value => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
// Without --as-of-month the cohorts roll to the latest completed month, as an install does.
const asOf = values['as-of-month'] || null;

const settings = Object.fromEntries(values.set.map(pair => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));

const install = {dataset: values.dataset, metadataDataset: values['metadata-dataset'],
  experimentalDataset: values['experimental-dataset'], store: values.store, timeZone: 'UTC', hasRosterCalendar: true};

/**
 * The SQL Metabase sends for one installed question: a field filter becomes a predicate on its
 * column (the Date filter on its `dateAlias` when it has one, Today on its alias), a value filter becomes a literal,
 * and an optional clause whose filters are not all set disappears, as Metabase drops it.
 */
function expand(question, sql, {store, channel, from, to}) {
  const home = question.metadata ? install.metadataDataset : question.experimental ? install.experimentalDataset : install.dataset;
  const column = name => `\`${home}.${question.table}\`.\`${name}\``;
  const tags = {};
  for (const filter of filtersIn(sql, {store, asOf})) {
    const value = settings[filter.id] ?? (Array.isArray(filter.default) ? filter.default[0] : filter.default);
    // DATE() rather than CAST, which BigQuery does not use to prune partitions, so the bytes
    // reported are what an installed question's range filter reads.
    if (filter.id === 'date') tags.date = question.dateAlias ? `${question.dateAlias} BETWEEN DATE ${literal(from)} AND DATE ${literal(to)}`
      : `DATE(${column(question.date)}) BETWEEN DATE ${literal(from)} AND DATE ${literal(to)}`;
    // Today is the day Metabase gives it in its report time zone, here the install's UTC.
    else if (filter.id === 'today') tags.today = `${filter.alias} = DATE ${literal(settings.today ?? new Date().toISOString().slice(0, 10))}`;
    else if (filter.id === 'as_of_month') { if (settings.as_of_month ?? asOf) tags.as_of_month = `DATE ${literal(settings.as_of_month ?? asOf)}`; }
    // Channel starts clear on the dashboards, so it is set only when asked for.
    else if (filter.id === 'channel') { if (settings.channel ?? channel) tags.channel = `${column('sm_channel')} = ${literal(settings.channel ?? channel)}`; }
    // --store makes the Store filter a value the installed SQL compares the store column with.
    else if (filter.id === 'store') tags.store = filter.variable ? literal(store) : `${column('sm_store_id')} = ${literal(store)}`;
    else if (value === undefined) continue;
    else if (filter.column) tags[filter.id] = filter.type === 'string/contains' ?
      `STRPOS(LOWER(${column(filter.column)}), LOWER(${literal(value)})) > 0` : `${column(filter.column)} = ${literal(value)}`;
    else tags[filter.id] = filter.variable === 'number' ? String(Number(value)) : literal(String(value));
  }
  const fill = text => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, tag) => {
    if (!tags[tag]) throw new Error(`${question.key}: required filter ${tag} has no test value.`);
    return tags[tag];
  });
  return fill(installedQuery(question, sql, install).replace(/\[\[([\s\S]*?)\]\]/g, (_m, clause) =>
      [...clause.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every(m => tags[m[1]]) ? clause : ''));
}

let failed = 0;
const sql = foundationSql();
// A variant is another card on its question's SQL, with its own display (a number card's guard).
const cards = questions.flatMap(question => [question, ...(question.variants || []).map(variant => ({...question, ...variant}))]
  .map(card => [card, sql[question.key]]));
for (const [question, text] of cards.filter(([q]) => !values.only || values.only.split(',').includes(q.key))) {
  const query = expand(question, text, values);
  const args = ['query', `--project_id=${values.project}`, '--use_legacy_sql=false', '--format=json', '--quiet',
    values.run ? `--maximum_bytes_billed=${values['max-bytes']}` : '--dry_run'];
  try {
    const out = execFileSync('bq', args, {input: query, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
    if (values.run) console.log(`ok   ${question.key}: ${JSON.parse(out || '[]').length} rows`);
    else console.log(`ok   ${question.key}: ${/"totalBytesProcessed":\s*"?(\d+)/.exec(out)?.[1] ?? '?'} bytes would be processed`);
  } catch (error) {
    failed++;
    // bq prints a query's error on stdout; stderr can hold only library warnings.
    console.log(`FAIL ${question.key}: ${(error.stdout?.toString().trim() || error.stderr || error.message).toString().trim().split('\n').slice(-3).join(' ')}`);
  }
}
process.exitCode = failed ? 1 : 0;
