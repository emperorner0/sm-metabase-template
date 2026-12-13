import {readFileSync} from 'node:fs';
import {modelCard, metricCard, sharedSqlCard, snippetName} from './content.mjs';
import {sqlExpression} from './catalog.mjs';
import {reportingMoney} from './formats.mjs';
import {filtersIn, dashboardParameters} from './filters.mjs';
import {questions, dashboards, combinedDashboard, VALID_SALES_CHANNELS} from '../foundation/questions.mjs';

const validSalesChannel = `sm_channel IN (${VALID_SALES_CHANNELS.map(channel => `'${channel}'`).join(', ')})`;
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

// A line `-- @include name` stands for foundation/sql/include/name.sql, so SQL that several
// questions share (comparison periods, shipping locations, first spend) has one source. An
// include may include others; one that reaches itself is refused.
function expand(sql, key, within = []) {
  return sql.replace(/^[ \t]*-- @include ([a-z_]+)[ \t]*$/gm, (_line, name) => {
    if (within.includes(name)) throw new Error(`${key}: foundation/sql/include/${name}.sql includes itself.`);
    let text;
    try { text = read(`../foundation/sql/include/${name}.sql`).replace(/\n$/, ''); }
    catch { throw new Error(`${key}: missing foundation/sql/include/${name}.sql.`); }
    return expand(text, key, [...within, name]);
  });
}

/**
 * Each question's SQL, read from foundation/sql/<key>.sql with its includes expanded. A literal
 * question (Start here) carries its generated SQL instead.
 */
export function foundationSql() {
  return Object.fromEntries(questions.map(question => {
    let sql = question.sql;
    if (sql === undefined) {
      try { sql = read(`../foundation/sql/${question.key}.sql`); }
      catch { throw new Error(`Missing foundation/sql/${question.key}.sql.`); }
    }
    const expanded = expand(sql, question.key).replaceAll('@valid_sales_channel', validSalesChannel);
    // Portfolio questions compare the store roster in one view. Their coverage uses that same scope.
    return [question.key, question.coverageTables && question.several ? expanded.replace('[[AND {{store}}]]', '') : expanded];
  }));
}

// Clicking a column sets dashboard filters from the clicked row, or from a filter's current
// value on this dashboard ({parameter: id}): on this dashboard, or on the dashboard a click
// opens. A filter the destination (or, for a current value, this dashboard) does not have is
// left out. A click on this dashboard with nothing left to set does nothing; one that opens
// another dashboard still opens it, with that dashboard's defaults.
function clickSettings(card, parameters, layouts, ids) {
  const column_settings = {};
  const sourceOf = from => typeof from === 'string' ? {type: 'column', id: from, name: from} :
    parameters.some(p => p.id === from.parameter) ?
      {type: 'parameter', id: from.parameter, name: parameters.find(p => p.id === from.parameter).name} : null;
  for (const click of card.clicks || []) {
    const target = click.dashboard && layouts.find(l => l.key === click.dashboard);
    if (click.dashboard && !target) continue;
    const available = (target || {parameters}).parameters;
    const parameterMapping = Object.fromEntries(Object.entries(click.set)
      .map(([id, from]) => [id, sourceOf(from)]).filter(([id, source]) => source && available.some(p => p.id === id))
      .map(([id, source]) => [id, {id, source, target: {type: 'parameter', id}}]));
    if (!target && !Object.keys(parameterMapping).length) continue;
    column_settings[JSON.stringify(['name', click.column])] = {click_behavior: target ?
      {type: 'link', linkType: 'dashboard', targetId: ids.get(click.dashboard) || 0, parameterMapping} :
      {type: 'crossfilter', parameterMapping}};
  }
  return Object.keys(column_settings).length ? {column_settings} : {};
}

// Compose only available dashboards. Questions and calculations are shared with the
// standalone dashboards, never copied; the combined dashboard shows every filter they show.
// A `combined: false` dashboard (Start here) stays on its own: its links open other
// dashboards, which Metabase does not follow from a public link of the combined one.
// Its cards keep Metabase's "No results": hiding an empty card applies on its own dashboard only.
function combine(available, options) {
  const layouts = available.filter(layout => layout.combined !== false);
  const tabs = [];
  const cards = [];
  for (const layout of layouts) {
    const offset = tabs.length;
    tabs.push(...(layout.tabs.length ? layout.tabs : [layout.label]));
    cards.push(...layout.cards.map(({hideWhenEmpty: _hideWhenEmpty, ...card}) => ({...card, tab: offset + (card.tab ?? 0)})));
  }
  const ids = new Set(layouts.flatMap(layout => layout.parameters.map(p => p.id)));
  return {...combinedDashboard, parameters: dashboardParameters(ids, options), tabs, cards};
}

// A card's `filters` show on that card (Metabase's inline_parameters) instead of the
// dashboard's filter bar. A filter is a dashboard's, whatever card shows it, so it moves
// only when every card that reads it sits on that card's tab: in the combined dashboard a
// filter that tabs share (Period) stays in the bar, where each tab can reach it.
function placeFilters(layout, uses) {
  const ids = new Set(layout.parameters.map(p => p.id));
  const cards = layout.cards.map(({filters = [], ...card}) => {
    const inline = filters.filter(id => ids.has(id) &&
      layout.cards.every(other => !uses.get(other.key)?.has(id) || other.tab === card.tab));
    return inline.length ? {...card, inline_parameters: inline} : card;
  });
  return {...layout, cards};
}

// A question's own table and the tables it joins must be synced with the columns it reads.
export function missingSource(question, tables, dataset) {
  const synced = name => tables.find(t => t.schema === dataset && t.name === name && t.active !== false);
  if (!synced(question.table)) return 'Source table is not synced in the selected dataset.';
  for (const [name, columns] of Object.entries(question.requires || {})) {
    const table = synced(name);
    if (!table) return `${name} is not synced in the selected dataset.`;
    const fields = new Set((table.fields || []).filter(f => f.active !== false).map(f => f.name));
    const absent = columns.filter(column => !fields.has(column));
    if (absent.length) return `${name} has no synced ${absent.join(', ')}.`;
  }
  return null;
}

/**
 * The dataset the data dictionary documents the `experimental` questions' tables in (the tenant's
 * experimental dataset), or null when it documents none of them, or them in several datasets.
 */
export function experimentalDataset(dictionary) {
  const tables = new Set(questions.filter(question => question.experimental).map(question => question.table));
  const datasets = [...new Set(dictionary.filter(row => tables.has(row.table_name)).map(row => row.dataset_name))];
  return datasets.length === 1 ? datasets[0] : null;
}

// Definition factories use the destination's own IDs. No exported Metabase IDs.
export function definitions(catalog, tables, sql, options) {
  const hasRosterCalendar = !missingSource({table: 'dim_stores', requires: {dim_stores: ['sm_store_id','store_timezone']}}, tables, options.dataset);
  const cardOptions = {...options, tables, hasRosterCalendar, money: reportingMoney(options.reportingCurrency)};
  const nodes = [];
  const unavailable = [...catalog.unavailable];
  for (const model of catalog.models) nodes.push({key: model.key, kind: 'card', dependencies: [],
    body: () => modelCard(model, options.database, options.dataset)});
  for (const metric of catalog.metrics) {
    const model = catalog.models.find(m => m.schema === options.dataset && m.name === metric.table);
    nodes.push({key: metric.key, kind: 'card', dependencies: [model.key, ...metric.dependencies.map(n => `metric:${n}`)],
      dimensions: [metric.time, 'sm_store_id', ...(model.columns.some(c => c.name === 'sm_channel') ? ['sm_channel'] : [])],
      body: ids => metricCard(metric, model, options.database, ids.get(model.key) || 0,
        new Map(catalog.metrics.map(m => [m.name, ids.get(m.key) || 0])), cardOptions.money)});
    nodes.push({key: `snippet:${metric.name}`, kind: 'snippet', dependencies: [metric.key, ...metric.dependencies.map(n => `snippet:${n}`)], body: () => ({
      name: snippetName(metric.name, options), content: sqlExpression(metric, catalog.metrics),
      description: `Canonical metric ${metric.name}, source ${metric.table}, time ${metric.time}. Generated from the warehouse catalog; use on this source table.`})});
  }
  const uses = new Map();
  // Content that compares stores (`several`) is left out of a warehouse with one store: not a
  // limitation to report, just nothing to compare.
  const shown = item => !(item.several && options.singleStore);
  for (const question of questions.filter(shown)) {
    if (question.live && options.live?.ready !== true) {
      unavailable.push({name: question.name, reason: options.live?.reason ?? 'Live entitlement and cache policy have not been verified.'});
      continue;
    }
    const dataset = question.metadata ? options.metadataDataset : question.experimental ? options.experimentalDataset : options.dataset;
    if (!dataset) { unavailable.push({name: question.name, reason: 'Source table is not published in this warehouse.'}); continue; }
    const table = tables.find(t => t.schema === dataset && t.name === question.table && t.active !== false);
    const missing = missingSource(question, tables, dataset);
    if (missing) { unavailable.push({name: question.name, reason: missing}); continue; }
    const required = [...new Set(Object.values(question.metrics || {}).flat())];
    if (!required.every(n => catalog.metrics.some(m => m.name === n && m.table === question.table))) {
      unavailable.push({name: question.name, reason: 'Required canonical metrics are unavailable or unsupported.'}); continue;
    }
    const body = ids => sharedSqlCard(question, sql[question.key], cardOptions, table, ids || new Map(), catalog.metrics);
    try { body(); } catch { unavailable.push({name: question.name, reason: 'Required filter columns or SQL outputs are unavailable.'}); continue; }
    const dependencies = required.map(n => `snippet:${n}`);
    const filters = new Set(filtersIn(sql[question.key], options).map(f => f.id));
    nodes.push({key: `question:${question.key}`, kind: 'card', dependencies, body});
    uses.set(`question:${question.key}`, filters);
    for (const variant of question.variants || []) {
      nodes.push({key: `question:${variant.key}`, kind: 'card', dependencies,
        body: ids => sharedSqlCard({...question, ...variant, settings: variant.settings}, sql[question.key], cardOptions, table, ids || new Map(), catalog.metrics)});
      uses.set(`question:${variant.key}`, filters);
    }
  }
  // A dashboard leaves out cards whose questions are unavailable (reported above), cards that
  // only open a dashboard left out (`opens`), and tabs left empty, and is skipped only when
  // nothing is left. It shows the filters its cards consume.
  const available = [];
  for (const layout of dashboards(options).filter(shown)) {
    const usable = layout.cards.filter(c => uses.has(c.key) && (!c.opens || available.some(a => a.key === c.opens)));
    const reportTabs = new Set(usable.filter(card => !card.coverageOnly).map(card => card.tab));
    const kept = usable.filter(card => !card.coverageOnly || reportTabs.has(card.tab))
      .map(({opens: _opens, coverageOnly: _coverageOnly, ...card}) => card);
    if (!kept.length) { unavailable.push({name: layout.name, reason: 'None of its questions are available.'}); continue; }
    const tabs = layout.tabs.filter((_, i) => kept.some(c => c.tab === i));
    const cards = kept.map(c => c.tab === null ? c : {...c, tab: tabs.indexOf(layout.tabs[c.tab])});
    available.push({...layout, tabs, cards, parameters: dashboardParameters(new Set(cards.flatMap(c => [...uses.get(c.key)])), options)});
  }
  // A tab's data availability question exists for its dashboard card, so a tab left without
  // reports installs none: no orphan question, and nothing on the Overview without its source.
  const placed = new Set(available.flatMap(layout => layout.cards.map(card => card.key)));
  const unplaced = new Set(questions.filter(question => question.coverageTables).map(question => `question:${question.key}`)
    .filter(key => !placed.has(key)));
  for (let index = nodes.length - 1; index >= 0; index--) if (unplaced.has(nodes[index].key)) nodes.splice(index, 1);
  const layouts = [...available, ...(available.length ? [combine(available, options)] : [])]
    .map(layout => placeFilters(layout, uses));
  for (const [index, layout] of layouts.entries()) {
    const targets = [...new Set(layout.cards.flatMap(c => (c.clicks || []).map(click => click.dashboard).filter(Boolean)))]
      .filter(key => layouts.some(l => l.key === key));
    // Apply follows this order, so a dashboard a click opens must already have its ID.
    if (targets.some(key => layouts.findIndex(l => l.key === key) >= index)) throw new Error(`${layout.key} links to a later dashboard.`);
    nodes.push({key: layout.key, kind: 'dashboard', dependencies: [...layout.cards.map(c => c.key), ...targets], layout,
      body: ids => ({layout, cards: layout.cards.map(({clicks, hideWhenEmpty, ...c}) => ({...c, card_id: ids.get(c.key) || 0,
        visualization_settings: {...clickSettings({clicks}, layout.parameters, layouts, ids), ...(hideWhenEmpty ? {'card.hide_empty': true} : {})}}))})});
  }
  return {nodes, unavailable};
}
