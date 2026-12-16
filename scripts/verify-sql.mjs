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
import {expandQuestion, installedCards, settingsFrom} from './installed-sql.mjs';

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
// Without --as-of-month the cohorts roll to the latest completed month, as an install does.
const asOf = values['as-of-month'] || null;

const settings = settingsFrom(values.set);

const install = {dataset: values.dataset, metadataDataset: values['metadata-dataset'],
  experimentalDataset: values['experimental-dataset'], store: values.store, timeZone: 'UTC', hasRosterCalendar: true};

let failed = 0;
// A variant is another card on its question's SQL, with its own display (a number card's guard).
const cards = installedCards();
for (const [question, text] of cards.filter(([q]) => !values.only || values.only.split(',').includes(q.key))) {
  const query = expandQuestion(question, text, {install, settings, asOf, ...values});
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
