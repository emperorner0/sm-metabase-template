// Maintainer preview only: each installed question's own SQL, run read-only on BigQuery through
// your `bq` login for one store and a bounded date range, as the rows a local capture shows.
// Rows stay in memory; the caller loads them into its preview database, removed on exit. Never commit
// them, and never put a customer warehouse's capture in an issue or pull request (CONTRIBUTING.md).
import {execFileSync} from 'node:child_process';
import {expandQuestion, installedCards} from '../installed-sql.mjs';

/** PostgreSQL types for BigQuery's scalar result types; anything else is shown as text. */
const PG_TYPES = {INTEGER: 'bigint', INT64: 'bigint', FLOAT: 'double precision', FLOAT64: 'double precision',
  NUMERIC: 'numeric', BIGNUMERIC: 'numeric', BOOLEAN: 'boolean', BOOL: 'boolean', DATE: 'date',
  DATETIME: 'timestamp', TIMESTAMP: 'timestamptz', TIME: 'time', STRING: 'text'};
const NUMBERS = new Set(['INTEGER', 'INT64', 'FLOAT', 'FLOAT64', 'NUMERIC', 'BIGNUMERIC']);
const BUFFER = 256 * 1024 * 1024;

function bq(project, args, query) {
  return execFileSync('bq', ['query', `--project_id=${project}`, '--use_legacy_sql=false', '--format=json', '--quiet', ...args],
    {input: query, encoding: 'utf8', maxBuffer: BUFFER, stdio: ['pipe', 'pipe', 'pipe']});
}

function typed(value, type) {
  if (value == null) return null;
  if (NUMBERS.has(type)) return Number(value);
  if (type === 'BOOLEAN' || type === 'BOOL') return value === true || value === 'true';
  return String(value);
}

/**
 * Rows and column types for each question `keys` names, keyed by question key. A dry run reads
 * the result schema; the run is capped at `maxBytes` billed and prints at most `maxRows` rows.
 */
export async function warehouseRows({keys, project, maxBytes, maxRows, ...scope}) {
  const rows = {};
  const types = {};
  const cards = installedCards().filter(([card]) => keys.has(card.key));
  for (const [question, sql] of cards) {
    if (Object.hasOwn(rows, question.key)) continue;
    const query = expandQuestion(question, sql, scope);
    let schema, result;
    try {
      schema = JSON.parse(bq(project, ['--dry_run'], query)).statistics.query.schema.fields;
      result = JSON.parse(bq(project, [`--maximum_bytes_billed=${maxBytes}`, `--max_rows=${maxRows}`], query) || '[]');
    } catch (error) {
      // bq prints a query's error on stdout. Never the rows.
      const detail = (error.stdout?.toString().trim() || error.message).split('\n').slice(-3).join(' ');
      throw new Error(`${question.key}: ${detail}`);
    }
    types[question.key] = Object.fromEntries(schema.map(field => [field.name, PG_TYPES[field.type] ?? 'text']));
    rows[question.key] = result.map(record => Object.fromEntries(schema.map(field => [field.name, typed(record[field.name], field.type)])));
    console.log(`rows ${question.key}: ${rows[question.key].length}`);
  }
  return {rows, types};
}
