import {liveContract} from '../foundation/live.mjs';
import {marker, scopeFor} from './ownership.mjs';
import {missingSource} from './foundation.mjs';

const MAX_RESPONSE_BYTES = 256 * 1024 * 1024;

export function metabaseUrl(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS Metabase URL, or HTTP on localhost, without credentials or query parameters.');
  }
  return url.href.replace(/\/$/, '');
}

async function readChunks(response, signal) {
  const chunks = [];
  let size = 0;
  // Keep the deadline attached to the body after fetch has returned the headers.
  const body = response.body?.pipeThrough(new TransformStream(), {signal});
  for await (const chunk of body ?? []) {
    size += chunk.length;
    // Card and dashboard lists grow with the instance. Bound a single response
    // at roughly 40,000 cards (about 6 KB each on v0.64.1).
    if (size > MAX_RESPONSE_BYTES) return null;
    chunks.push(chunk);
  }
  return chunks;
}

export function client(url, token, {session = false, fetch: request = globalThis.fetch} = {}) {
  const base = metabaseUrl(url);
  if (!token || /[\r\n]/.test(token)) throw new Error('The Metabase token file is empty or invalid.');
  return async (method, path, body) => {
    for (let attempt = 1; ; attempt++) {
      const signal = AbortSignal.timeout(60_000);
      let response, chunks;
      try {
        response = await request(base + path, {
          method, redirect: 'error', signal,
          headers: {'Content-Type': 'application/json', Accept: 'application/json',
            [session ? 'X-Metabase-Session' : 'X-API-Key']: token},
          ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        });
        if (response.ok) chunks = await readChunks(response, signal);
      } catch (error) {
        // A 200 can still lose its body in transit. Start the read again from
        // byte zero. A write whose reply was lost may already have applied.
        const code = error?.cause?.code;
        const interrupted = response?.ok || signal.aborted || code === 'UND_ERR_SOCKET' || code === 'ECONNRESET';
        if (method === 'GET' && attempt === 1 && interrupted) continue;
        throw new Error(`Metabase ${method} ${path}: connection failed or timed out.`);
      }
      // The status lets a caller tell a deleted object (404) from a failure.
      if (!response.ok) throw Object.assign(new Error(`Metabase ${method} ${path}: HTTP ${response.status}.`), {status: response.status});
      if (chunks === null) throw new Error(`Metabase ${path}: response exceeds the protocol size limit.`);
      try {
        const bytes = Buffer.concat(chunks);
        return bytes.length ? JSON.parse(bytes.toString()) : null;
      } catch { throw new Error(`Metabase ${path}: invalid JSON response.`); }
    }
  };
}

export function identifier(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('Dataset names must be BigQuery identifiers.');
  return value;
}

// A failed query names the warehouse's own error, as Metabase reports it.
async function metadataRows(api, database, query, label) {
  const result = await api('POST', '/api/dataset', {database, type: 'native', native: {query}});
  if (result.status !== 'completed') {
    throw new Error(`The ${label} query failed${typeof result.error === 'string' ? `: ${result.error}` : ''}. No content was changed.`);
  }
  if (result.data?.rows_truncated) throw new Error(`The ${label} query was truncated. No content was changed.`);
  const names = result.data.cols.map(c => c.name);
  return result.data.rows.map(row => Object.fromEntries(names.map((n, i) => [n, row[i]])));
}

// The store roster supplies the dashboard scope and display defaults. Without --store the Store filter is empty and the
// dashboards total money across every store, and money is never summed across currencies
// (AGENTS.md rule 4), so a warehouse whose stores report in more than one currency installs only
// with --store. A warehouse with one store gets no store choice and no All stores view. And the
// reporting store (--store, or the only one) sets the time zone whose calendar the cohorts' latest
// completed month follows; without one it is UTC. Like a question, the read needs its source
// synced. When it is not, or when the roster cannot be read with --store given, the dashboards keep
// their store choice and the check is returned for the plan's unsupported list. Without --store a
// failed read stops the plan: the currency check must not be skipped.
export async function readStoreRoster(api, tables, {database, dataset, store}) {
  const check = store ? 'Store roster check' : 'Store currency check';
  const missing = missingSource({table: 'dim_stores', requires: {dim_stores: ['sm_store_id', 'store_currency_code']}}, tables, dataset);
  if (missing) return {stores: null, timeZone: null, reportingCurrency: null, unchecked: [{name: check, reason: missing}]};
  // The time zone is optional: without it the cutoff follows UTC, and the currency check still runs.
  const zoned = !missingSource({table: 'dim_stores', requires: {dim_stores: ['store_timezone']}}, tables, dataset);
  const query = `SELECT DISTINCT sm_store_id AS store, store_currency_code AS currency,
    ${zoned ? 'store_timezone' : 'CAST(NULL AS STRING)'} AS time_zone
    FROM \`${identifier(dataset)}.dim_stores\` ORDER BY store`;
  // The reason reaches hosted install summaries, so it never quotes the warehouse's error.
  const unread = {stores: null, timeZone: null, reportingCurrency: null, unchecked: [{name: check, reason: 'The store roster could not be read.'}]};
  let rows;
  try { rows = await metadataRows(api, database, query, 'store roster'); }
  catch (error) { if (!store) throw error; return unread; }
  if (!rows.every(row => typeof row.store === 'string')) {
    if (!store) throw new Error('The store roster query returned no store IDs. No content was changed.');
    return unread;
  }
  // Unset first, as BigQuery orders NULL.
  const codes = rows.map(row => typeof row.currency === 'string' ? row.currency.trim().toUpperCase() || null : null);
  const currencies = [...new Set(codes)].sort((a, b) => a === null ? -1 : b === null ? 1 : a < b ? -1 : 1);
  if (!store && currencies.length > 1) {
    throw new Error(`Stores in ${dataset} report in more than one currency (${currencies.map(c => c ?? 'unset').join(', ')}). ` +
      'Without --store, the dashboards total money across every store. ' +
      'Pass --store STORE_ID to install for one store. No content was changed.');
  }
  // A card's currency is static. The Store filter can switch stores even when --store
  // supplies a default, and All stores always includes the entire roster.
  const reportingCurrency = currencies.length === 1 && Intl.supportedValuesOf('currency').includes(currencies[0]) ? currencies[0] : null;
  const stores = new Set(rows.map(row => row.store)).size;
  const reporting = rows.find(row => row.store === store) ?? (stores === 1 ? rows[0] : null);
  // Written into SQL as a literal, so only an IANA name (or UTC) is used.
  const timeZone = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(reporting?.time_zone ?? '') ? reporting.time_zone : null;
  return {stores, timeZone, reportingCurrency, unchecked: []};
}

// value_format is read through the row's JSON so a warehouse whose metadata predates
// it still plans: the field is then NULL and the plan says formats are unpublished.
const valueFormat = alias => `JSON_VALUE(TO_JSON_STRING(${alias}), '$.value_format') AS value_format`;

export async function readWarehouse(api, database, metadataDataset) {
  const schema = identifier(metadataDataset);
  const query = `SELECT metric_name, metric_label, metric_type, calculation, has_filter,
    filter_condition, underlying_model, metric_time_expression, metric_time_grains, dependent_metrics,
    metric_description, is_abbreviation, preferred_metric_name, ${valueFormat('catalog')}
    FROM \`${schema}.dim_semantic_metric_catalog\` AS catalog`;
  // One row per documented table/description keeps column-level dictionaries
  // below Metabase's ordinary result-row limit without reading business data.
  const dictionaryQuery = `SELECT dataset_name, table_name, table_description,
    TO_JSON_STRING(ARRAY_AGG(STRUCT(column_name, column_description, value_format) ORDER BY column_name)) AS columns
    FROM (SELECT DISTINCT dataset_name, table_name, table_description, column_name, column_description,
      ${valueFormat('dictionary')} FROM \`${schema}.dim_data_dictionary\` AS dictionary)
    GROUP BY dataset_name, table_name, table_description`;
  const [metadata, rows, dictionary] = await Promise.all([
    api('GET', `/api/database/${database}/metadata`),
    metadataRows(api, database, query, 'semantic catalog'),
    metadataRows(api, database, dictionaryQuery, 'data dictionary'),
  ]);
  try {
    return {tables: metadata.tables, rows,
      dictionary: dictionary.map(row => ({...row, columns: JSON.parse(row.columns)}))};
  } catch {
    throw new Error('The data dictionary returned invalid column metadata. No content was changed.');
  }
}

// Live is outside the Core dictionary. Re-read status and supported Metabase cache
// policy on both plan and apply. Never change a customer's global cache settings.
async function appliesToLive(api, model, policies, options) {
  const overrides = policies.filter(p => p.strategy?.type !== 'nocache');
  if (!overrides.length) return false;
  if (model === 'root' || overrides.some(p => !Number.isSafeInteger(p.model_id) || p.model_id <= 0)) return true;
  const ids = new Set(overrides.map(p => p.model_id));
  if (model === 'database') return ids.has(options.database);
  const kind = model === 'question' ? 'card' : 'dashboard';
  const relevant = key => kind === 'card' ? key.startsWith('question:live_') :
    ['dashboard:live', 'dashboard:foundation'].includes(key);
  if (Object.entries(options.ownership?.objects ?? {}).some(([key, o]) => relevant(key) && ids.has(o.id))) return true;
  const scope = scopeFor(options);
  for (const suffix of ['', '?f=archived']) {
    const result = await api('GET', '/api/' + kind + suffix);
    const objects = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(objects) || result.total > objects.length) return true;
    for (const object of objects) {
      if (!ids.has(object.id)) continue;
      const saved = marker(object.description);
      if (saved?.scope === scope && relevant(saved.key)) return true;
    }
  }
  return false;
}

export async function readLiveCapability(api, tables, options) {
  const {database, dataset, store} = options;
  if (!tables.some(t => t.schema === dataset && t.name === 'rpt_live_status' && t.active !== false))
    return {ready: false, reason: 'Live is not published or synced in this warehouse.'};
  try {
    const properties = await api('GET', '/api/session/properties');
    const models = properties.version?.tag?.startsWith('v0.') ? ['root'] : ['root', 'database', 'dashboard', 'question'];
    for (const model of models) {
      const policies = await api('GET', '/api/cache?model=' + model);
      if (!Array.isArray(policies.data) || policies.total > policies.data.length ||
          (model === 'root' && properties?.['enable-query-caching'] === true && !policies.data.some(p => p.strategy?.type === 'nocache')) ||
          await appliesToLive(api, model, policies.data, options))
        return {ready: false, reason: 'Live requires verified uncached Metabase reads. Disable caching or review the Live cache policy before installing these cards.'};
    }
    const rows = await metadataRows(api, database,
      `SELECT COUNTIF(state != 'disabled'
         AND date >= DATE_SUB(CURRENT_DATE(IF(metric_family = 'ads', COALESCE(source_timezone, reporting_timezone), reporting_timezone)), INTERVAL 1 DAY)
         AND checked_at BETWEEN TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 600 SECOND) AND TIMESTAMP_ADD(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)) > 0 AS enabled,
         COUNT(*) > 0 AND COUNTIF(state = 'disabled'
           AND checked_at BETWEEN TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 600 SECOND) AND TIMESTAMP_ADD(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)) = COUNT(*) AS disabled,
         COUNT(*) > 0 AND COUNTIF(state = 'disabled' AND reason = 'disabled'
           AND checked_at <= CURRENT_TIMESTAMP()) = COUNT(*) AS parked
       FROM \`${identifier(dataset)}.rpt_live_status\`
       WHERE TRUE ${store ? 'AND smcid = ' + JSON.stringify(store) : ''}`, 'Live availability');
    // A final disable stops delivery. Reconfirm the three actual empty
    // definitions before acting on a parked (stale) status.
    if (rows[0]?.parked === true && rows[0].enabled === false && !rows[0].disabled) {
      const expected = Object.entries(liveContract.empty_view_sha256);
      const actual = await metadataRows(api, database,
        `SELECT table_name, LOWER(TO_HEX(SHA256(TRIM(view_definition)))) AS digest
         FROM \`${identifier(dataset)}.INFORMATION_SCHEMA.VIEWS\`
         WHERE table_name IN (${expected.map(([name]) => JSON.stringify(name)).join(', ')})`, 'Live view verification');
      if (actual.length === expected.length && expected.every(([name, digest]) =>
          actual.some(row => row.table_name === name && row.digest === digest)))
        return {ready: false, disabled: true, reason: 'Live publications are verified empty.'};
    }
    if (rows[0]?.disabled === true && rows[0].enabled === false)
      return {ready: false, disabled: true, reason: 'Live is disabled in this scope.'};
    return rows[0]?.enabled === true ? {ready: true} : {ready: false, reason: 'Live has no currently enabled, checked stores in this scope.'};
  } catch {
    return {ready: false, reason: 'Live status or Metabase cache policy could not be verified. Existing Core dashboards are unaffected.'};
  }
}
