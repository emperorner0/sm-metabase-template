import {randomUUID} from 'node:crypto';
import {mappings} from '../../src/snapshot.mjs';
import {questions, dashboards} from '../../foundation/questions.mjs';
import {fixtureFoundation, foundationTables, liveTable} from '../../tests/fixtures.mjs';
import {rows, emptyTypes} from './rows.mjs';

const quote = name => '"' + name.replaceAll('"', '""') + '"';
const isoDate = /^\d{4}-\d\d-\d\d$/;
const isoTime = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
function literal(value, type) {
  if (value == null) return 'NULL';
  if (typeof value !== 'string') return String(value);
  return (type ? type + ' ' : '') + "'" + value.replaceAll("'", "''") + "'";
}

/**
 * A question's result set as PostgreSQL. `types` (column to PostgreSQL type, from a warehouse
 * run) casts each column; without it, the synthetic rows' literals and emptyTypes decide.
 */
function sampleQuery(records, types) {
  if (!records.length) {
    const columns = Object.entries(types).map(([name, type]) => 'NULL::' + type + ' AS ' + quote(name));
    return 'SELECT ' + columns.join(', ') + ' WHERE FALSE';
  }
  const columns = Object.keys(records[0]);
  const typeOf = key => [['DATE', isoDate], ['TIMESTAMPTZ', isoTime]]
    .find(([, pattern]) => records.every(row => row[key] == null || pattern.test(row[key])))?.[0];
  const literalTypes = Object.fromEntries(columns.map(key => [key, typeOf(key)]));
  const values = records.map(record => '(' + columns.map(key => literal(record[key], literalTypes[key])).join(', ') + ')');
  const select = types ? columns.map(name => 'CAST(' + quote(name) + ' AS ' + types[name] + ') AS ' + quote(name)).join(', ') : '*';
  return 'SELECT ' + select + ' FROM (VALUES ' + values.join(',\n') + ') AS fixture(' + columns.map(quote).join(', ') + ')';
}

/**
 * Installs the foundation dashboards into a new Metabase at `origin`, reading the fixture
 * PostgreSQL on loopback at `port`. `data` replaces the synthetic rows with a warehouse run's
 * rows and column types; `dateRange` is the Date filter's default.
 */
export async function seed(origin, password, {port = 5432, data = null, dateRange = '2026-10-01~2026-10-28'} = {}) {
  // Warehouse rows replace the synthetic rows for the questions they cover.
  const results = {...rows, ...data?.rows};
  let session;
  const api = async (method, path, body) => {
    const response = await fetch(origin + '/api/' + path, {method, headers: {'Content-Type': 'application/json',
      ...(session ? {'X-Metabase-Session': session} : {})}, body: JSON.stringify(body)});
    if (!response.ok) {
      const detail = path.endsWith('/query') ? (await response.json()).via?.[0]?.error || '' : '';
      throw new Error(method + ' ' + path + ' returned ' + response.status + ' ' + detail.slice(0, 2200));
    }
    return response.status === 204 ? null : response.json();
  };
  const token = (await api('GET', 'session/properties'))['setup-token'];
  if (!token) throw new Error('Capture requires a new Metabase application database.');
  session = (await api('POST', 'setup', {token, prefs: {site_name: 'Foundation fixture', allow_tracking: false},
    user: {first_name: 'Sample', last_name: 'Viewer', email: 'viewer@example.test', password: 'Sample-' + randomUUID()}})).id;
  const database = await api('POST', 'database', {engine: 'postgres', name: 'Visual fixture',
    details: {host: '127.0.0.1', port, dbname: 'postgres', user: 'postgres', password, ssl: false}});
  let sampleTable;
  for (let attempt = 0; attempt < 30 && !sampleTable; attempt++) {
    const {tables} = await api('GET', 'database/' + database.id + '/metadata');
    sampleTable = tables.find(t => t.name === 'filter_values' && t.fields?.some(f => f.name === 'store_id'));
    if (!sampleTable) await new Promise(r => setTimeout(r, 500));
  }
  if (!sampleTable) throw new Error('Metabase did not sync the fixture filter fields.');
  const {nodes} = fixtureFoundation({database: database.id, asOf: '2026-10-01'});
  const combined = nodes.find(node => node.key === 'dashboard:foundation');
  // Core installs without Live, which installs on its own dashboard below. Match the Core catalog.
  const layouts = dashboards().filter(layout => layout.key !== 'dashboard:live');
  if (combined.layout.cards.length !== layouts.filter(d => d.combined !== false).flatMap(d => d.cards).length) throw new Error('Fixture catalog omitted foundation cards.');
  const ids = new Map();
  const cards = new Map();
  const emptySamples = new Set();
  // Install a foundation's placed questions, then its dashboards, each drill destination before
  // the combined view that links to it.
  const install = async nodes => {
    const dashboardNodes = nodes.filter(node => node.kind === 'dashboard');
    const questionKeys = new Set(dashboardNodes.flatMap(node => node.layout.cards.map(card => card.key)));
    for (const key of questionKeys) {
      const recipe = questions.find(q => [q, ...(q.variants || [])].some(v => 'question:' + v.key === key));
      const body = nodes.find(n => n.key === key).body(ids);
      const native = body.dataset_query.native;
      const tags = Object.fromEntries(Object.entries(native['template-tags']).filter(([, tag]) => tag.type !== 'snippet'));
      // Preserve filter widgets and mappings. Store predicates distinguish connected and missing commerce sources.
      const clauses = [];
      for (const [name, tag] of Object.entries(tags)) {
        if (tag.type === 'dimension') {
          // Every date filter (Date, Today) needs a date column; a text column fails its comparison.
          const field = tag['widget-type']?.startsWith('date/') ? 'day' : name === 'store' ? 'store_id' : 'label';
          tag.dimension = ['field', sampleTable.fields.find(f => f.name === field).id, null];
          delete tag.alias; // Seed questions read filter_values rather than the warehouse calendar CTE.
          if (name === 'store' && (recipe.key === 'module_availability' || recipe.coverageTables)) {
            clauses.push('[[AND EXISTS (SELECT 1 FROM filter_values WHERE {{store}} AND filter_values.store_id = sample_rows.sm_store_id)]]');
          } else if (name === 'store' && results.module_availability.some(row => row.availability !== 'Available' && (row.table_name === recipe.table || Object.hasOwn(recipe.requires || {}, row.table_name)))) {
            // Each populated commerce result is from store-1; the second store exercises missing-source UX.
            clauses.push("[[AND EXISTS (SELECT 1 FROM filter_values WHERE {{store}} AND store_id = 'store-1')]]");
          } else clauses.push('[[AND (TRUE OR EXISTS (SELECT 1 FROM ' + quote(sampleTable.name) + ' WHERE {{' + name + '}}))]]');
        } else clauses.push('[[AND (TRUE OR CAST({{' + name + '}} AS text) IS NULL)]]');
      }
      native.query = 'SELECT * FROM (' + sampleQuery(results[recipe.key], data?.types[recipe.key] ?? (results[recipe.key].length ? null : emptyTypes[recipe.key])) + ') AS sample_rows WHERE TRUE\n' + clauses.join('\n');
      native['template-tags'] = tags;
      const card = await api('POST', 'card', body);
      if (key === 'question:kpis') {
        const result = await api('POST', 'card/' + card.id + '/query', {parameters: []});
        if (result.error) throw new Error('Fixture query: ' + result.error + ' ' + String(JSON.stringify(result.via?.map(e => e.message))).slice(0,500));
      }
      ids.set(key, card.id);
      cards.set(key, body);
      if (!results[recipe.key].length) emptySamples.add(card.id);
    }
    for (const node of dashboardNodes) {
      const {layout, cards: placements} = node.body(ids);
      const date = layout.parameters.find(parameter => parameter.id === 'date');
      if (date) date.default = dateRange;
      const dashboard = await api('POST', 'dashboard', {name: layout.name, parameters: layout.parameters});
      const tabs = layout.tabs.map((name, i) => ({id: -(i + 1), name, position: i}));
      await api('PUT', 'dashboard/' + dashboard.id, {tabs, parameters: layout.parameters,
        dashcards: placements.map((card, i) => ({id: -(i + 1), card_id: card.card_id, row: card.row, col: card.col,
          size_x: card.size_x, size_y: card.size_y, dashboard_tab_id: card.tab === null ? null : tabs[card.tab].id,
          inline_parameters: card.inline_parameters || [], visualization_settings: card.visualization_settings,
          parameter_mappings: mappings(cards.get(card.key), card.card_id, layout.parameters)}))});
      ids.set(node.key, dashboard.id);
    }
  };
  await install(nodes);
  const dashboardId = ids.get(combined.key);
  const saved = await api('GET', 'dashboard/' + dashboardId);
  if (saved.dashcards.length !== combined.layout.cards.length) throw new Error('Fixture lost dashboard cards.');
  const {uuid} = await api('POST', 'dashboard/' + dashboardId + '/public_link', {});
  const routes = saved.tabs.map((tab, i) => ({route_id: tab.name.toLowerCase().replaceAll(' ', '-'), priority: i + 1, title: combined.layout.name,
    tab: tab.name, count: saved.dashcards.filter(card => card.dashboard_tab_id === tab.id &&
      !(card.visualization_settings?.['card.hide_empty'] && emptySamples.has(card.card_id))).length,
    path: '/public/dashboard/' + uuid + '?tab=' + tab.id + '-' + encodeURIComponent(tab.name.toLowerCase().replaceAll(' ', '-'))}));
  // Live on its own dashboard, for one store, as a hosted install (always --store) shows it.
  const live = fixtureFoundation({database: database.id, asOf: '2026-10-01', store: 'store-1', live: {ready: true}},
    [...foundationTables, liveTable]).nodes.filter(node => node.key === 'dashboard:live' || node.key.startsWith('question:live_'));
  await install(live);
  const liveLayout = live.find(node => node.key === 'dashboard:live').layout;
  const liveId = ids.get('dashboard:live');
  const livePublic = await api('POST', 'dashboard/' + liveId + '/public_link', {});
  routes.push({route_id: 'live', priority: routes.length + 1, title: liveLayout.name, tab: liveLayout.label,
    count: (await api('GET', 'dashboard/' + liveId)).dashcards.length, path: '/public/dashboard/' + livePublic.uuid});
  return routes;
}
