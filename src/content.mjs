import {bind, field} from './catalog.mjs';
import {scopeFor} from './ownership.mjs';
import {modelColumnFormat, columnSettings, formatMoneyText} from './formats.mjs';
import {filtersIn} from './filters.mjs';
import {columnTitles, outputFormats} from '../foundation/questions.mjs';

export function modelCard(model, database, dataset = model.schema) {
  const title = model.name.replace(/^rpt_/, '').replaceAll('_', ' ');
  return {name: model.schema === dataset ? title : `${model.schema}: ${title}`, type: 'model', display: 'table',
    description: `SourceMedium ${model.schema}.${model.name}. ${model.description}\nExplore at this table's published grain. Apply bounded dates where available and a single reporting currency for financial measures. Warehouse logic and types are preserved.`,
    visualization_settings: {}, parameters: [],
    dataset_query: {database, type: 'query', query: {'source-table': model.id, fields: model.columns.map(field)}},
    result_metadata: model.columns.map(f => {
      const format = modelColumnFormat(f.value_format);
      return {name: f.name, display_name: f.display_name || f.name,
        base_type: f.base_type, effective_type: f.base_type, field_ref: field(f), id: f.id, source: 'fields',
        description: f.description || null,
        semantic_type: format.semantic_type || f.semantic_type || (['sm_store_id', 'sm_channel'].includes(f.name) ? 'type/Category' : null),
        ...(format.settings ? {settings: format.settings} : {})};
    })};
}

// Metabase names a metric's result column after its aggregation; a conditional sum
// also names its column (v0.64.1 returns `sum_where_order_net_revenue`).
const resultColumn = ([fn, input]) => fn === 'sum-where' ? `sum_where_${input.field}` :
  {'/': 'expression', distinct: 'count', count: 'count', sum: 'sum', avg: 'avg', min: 'min', max: 'max'}[fn];

// The catalog's own unit, so a metric displays correctly even where its model column
// carries none, and a ratio, which inherits nothing, displays at all.
export function metricCard(metric, model, database, modelId, metricIds, money) {
  const settings = columnSettings(metric.valueFormat, money);
  const column = JSON.stringify(['name', resultColumn(metric.calculation)]);
  return {name: metric.label, type: 'metric', display: 'line', parameters: [],
    visualization_settings: Object.keys(settings).length ? {column_settings: {[column]: settings}} : {},
    description: `${metric.description}\nCanonical metric: ${metric.name}. Definition source: sm_metadata.dim_semantic_metric_catalog. Calculation: ${metric.canonical.calculation}. Time: ${metric.time}. Refresh with the SourceMedium adapter to check for definition drift.`,
    dataset_query: {database, type: 'query', query: {'source-table': `card__${modelId}`,
      aggregation: [bind(metric.calculation, model.columns, metricIds)]}}};
}

/** Every name the SQL gives with AS, outside comments. */
export const outputAliases = sql => [...sql.replace(/--[^\n]*/g, '').matchAll(/\bAS\s+([A-Za-z_][A-Za-z0-9_]*)\b/gi)].map(m => m[1]);

// A comparison output (compare_net_revenue, compare2_net_revenue) displays like its base.
export function outputFormat(recipe, alias, metrics) {
  const metric = recipe.metrics?.[alias];
  if (typeof metric === 'string') return metrics.find(m => m.name === metric)?.valueFormat ?? null;
  if (Array.isArray(metric)) return outputFormats[alias] ?? null;
  if (alias in outputFormats) return outputFormats[alias];
  const base = /^compare2?_(.+)$/.exec(alias)?.[1];
  return base ? outputFormat(recipe, base, metrics) : null;
}

// A comparison output takes its base column's title, marked with the comparison it shows.
function titleOf(name) {
  if (columnTitles[name]) return columnTitles[name];
  const [, slot, base] = /^(compare2?)_(.+)$/.exec(name) || [];
  return base && columnTitles[base] ? `${columnTitles[base]} (${slot === 'compare' ? 'comparison' : 'second comparison'})` : null;
}

// The filters the SQL names become its template tags: a field filter on a column of the
// question's own table, or a value the SQL reads.
// A filter's `field`, or a question's `dateField` for the Date filter, types the filter from a
// DATE column of another table in the dataset; its `alias`, or the question's `dateAlias`, is
// the column of the SQL it applies to.
function templateTags(recipe, sql, options, table) {
  const tags = {};
  for (const filter of filtersIn(sql, options)) {
    const common = {id: filter.id, name: filter.id, 'display-name': filter.name, required: !!filter.required};
    const typed = filter.field ?? (filter.id === 'date' && recipe.dateField);
    const source = typed ? options.tables?.find(t => t.schema === options.dataset && t.name === typed.table && t.active !== false) : table;
    const name = typed ? typed.column : filter.column === 'date' ? recipe.date : filter.column;
    const column = name && source?.fields.find(f => f.name === name && f.active !== false);
    if (name && !column) throw new Error(`Missing ${typed ? typed.table : recipe.table} filter column ${name}.`);
    if (filter.variable) {
      // A variable takes one value; its dashboard filter keeps Metabase's list form.
      const value = Array.isArray(filter.default) ? filter.default[0] : filter.default;
      tags[filter.id] = {...common, type: filter.variable, ...(value === undefined ? {} : {default: value})};
      continue;
    }
    const alias = filter.alias ?? (filter.id === 'date' ? recipe.dateAlias : undefined);
    tags[filter.id] = {...common, type: 'dimension', dimension: field(column), 'widget-type': filter.type,
      ...(alias ? {alias} : {}),
      ...(filter.default === undefined ? {} : {default: filter.default})};
  }
  return tags;
}

// The question's SQL before Metabase fills its filters: the store calendar, the mandatory store
// and money text, still naming its datasets by placeholder.
function preparedSql(recipe, sql, options) {
  // Older rows can have an invalid reporting zone. A fallback belongs to the row's
  // store, including when the merchant switches the default Store filter.
  if (sql.includes('STORE_CALENDAR_ROSTER')) {
    const roster = options.hasRosterCalendar
      ? `SELECT sm_store_id, IF(MIN(store_timezone) = MAX(store_timezone), MIN(store_timezone), NULL) AS roster_timezone,
         SAFE.DATE(CURRENT_TIMESTAMP(), IF(MIN(store_timezone) = MAX(store_timezone), MIN(store_timezone), NULL)) AS roster_today
         FROM \`DATASET.dim_stores\` GROUP BY sm_store_id`
      : 'SELECT CAST(NULL AS STRING) AS sm_store_id, CAST(NULL AS STRING) AS roster_timezone, CAST(NULL AS DATE) AS roster_today WHERE FALSE';
    sql = sql.replaceAll('STORE_CALENDAR_ROSTER', '(' + roster + ')')
      .replaceAll('STORE_LOCAL_TODAY', 'COALESCE(SAFE.DATE(CURRENT_TIMESTAMP(), reporting_timezone), roster_today)');
  }
  if (options.store) {
    // Keep the store predicate mandatory even when the question is opened outside a
    // dashboard. Source tables are unaliased, including metadata questions.
    const dataset = recipe.metadata ? 'METADATA' : recipe.experimental ? 'EXPERIMENTAL' : 'DATASET';
    sql = sql.replaceAll('[[AND {{store}}]]', `AND \`${dataset}.${recipe.table}\`.sm_store_id = {{store}}`);
  }
  // Original amounts have a currency column per row, including in stores with one reporting currency.
  return formatMoneyText(sql, recipe.currencyBasis === 'source' ? null : options.money);
}

// Metabase's comparison number throws when rows exist but the selected value
// is null (for example, revenue / order with no orders), and a plain number card
// shows a blank. Keep undefined ratios undefined and return no rows so Metabase
// uses its normal empty state. Zero is still a valid value, and comparison
// columns retain their original values. The placeholders become the warehouse's datasets.
function finalQuery(recipe, sql, options) {
  if (['smartscalar', 'scalar'].includes(recipe.display) && recipe.settings?.['scalar.field']) {
    const column = recipe.settings['scalar.field'].replaceAll('\\', '\\\\').replaceAll('`', '\\`');
    sql = `SELECT * FROM (\n${sql.trim().replace(/;$/, '')}\n) AS number_card\nWHERE number_card.\`${column}\` IS NOT NULL\n`;
  }
  // The coverage list names a dataset, while a FROM clause names the full table.
  // The standalone SQL verifier supplies one explicit dataset for all experimental inputs.
  const datasetFor = name => options.datasets ? options.datasets.get(name) : options.experimentalDataset;
  return sql.replaceAll('METADATA', options.metadataDataset).replaceAll('DATASET', options.dataset)
    .replaceAll(/'EXPERIMENTAL\.(\w+)'/g, (_, name) => {
      const dataset = datasetFor(name);
      return dataset === null ? 'CAST(NULL AS STRING)' : `'${dataset ?? options.dataset}'`;
    })
    .replaceAll(/EXPERIMENTAL\.(\w+)/g, (_, name) => {
      const dataset = datasetFor(name);
      if (!dataset) throw new Error(`No unique dataset for ${name}.`);
      return `${dataset}.${name}`;
    })
    .replaceAll('REPORTING_TIME_ZONE', options.timeZone ?? 'UTC');
}

/** The query a question installs with, its template tags unfilled (scripts/verify-sql.mjs fills them). */
export const installedQuery = (recipe, sql, options) => finalQuery(recipe, preparedSql(recipe, sql, options), options);

export function nativeCard(recipe, sql, options, table, metrics = []) {
  sql = preparedSql(recipe, sql, options);
  const reportingCurrency = recipe.currencyBasis === 'source' ? null : options.money;
  const tags = templateTags(recipe, sql, options, table);
  const aliases = outputAliases(sql);
  // Keep legacy settings for the global title list. Currency belongs to this
  // query's columns. A wildcard can also return unnamed fields from its sources.
  const declared = Object.keys(recipe.columns || {});
  const identifiers = recipe.literal ? aliases : sql.toLowerCase().match(/\w+/g) || [];
  const wildcardFields = sql.includes('*')
    ? [...(table?.fields ?? []).map(f => f.name), ...Object.values(recipe.requires ?? {}).flat()]
    : [];
  const referenced = new Set([...declared, ...identifiers, ...wildcardFields]);
  const column_settings = Object.fromEntries([...new Set([...Object.keys(columnTitles), ...declared, ...aliases])].flatMap(name => {
    const title = titleOf(name);
    const money = referenced.has(name) ? reportingCurrency : null;
    const settings = {...(title ? {column_title: title} : {}), ...columnSettings(outputFormat(recipe, name, metrics), money),
      ...recipe.columns?.[name]};
    return Object.keys(settings).length ? [[JSON.stringify(['name', name]), settings]] : [];
  }));
  return {name: recipe.name, type: 'question', display: recipe.display || 'table', parameters: [],
    description: recipe.description, visualization_settings: {column_settings, ...(recipe.settings || {})},
    dataset_query: {database: options.database, type: 'native', native: {
      query: finalQuery(recipe, sql, options), 'template-tags': tags}}};
}

export const snippetName = (metric, options) => `SM ${scopeFor(options).slice(0, 8)} ${metric}`;

// Only these four additive metrics and their published ratios can be rolled up
// from one row per day. An independently updated catalog may use different math
// (e.g. COUNT DISTINCT or a filtered ratio); its snippets still run over raw facts.
function trendSupportsRunningSums(recipe, metrics) {
  const calculation = name => metrics.find(metric => metric.name === name)?.calculation;
  const {net_revenue, summary_orders, ad_spend, sessions, mer, net_revenue_per_summary_order} = recipe.metrics;
  const additive = [net_revenue, summary_orders, ad_spend, sessions].every(name =>
    ['sum', 'sum-where', 'count'].includes(calculation(name)?.[0]));
  const ratio = calculation(mer);
  return additive && ratio?.[0] === '/' && ratio[1]?.metric === net_revenue && ratio[2]?.metric === ad_spend &&
    net_revenue_per_summary_order?.[0] === net_revenue && net_revenue_per_summary_order?.[1] === summary_orders;
}

export function sharedSqlCard(recipe, sql, options, table, ids, metrics = []) {
  if (sql.includes('/* @running_sums */') && !trendSupportsRunningSums(recipe, metrics)) {
    sql = sql.replace('TRUE /* @running_sums */', 'FALSE')
      .replace('= days.day /* @trend_fact_day */',
        "BETWEEN IF({{trend_values}} = 'cumulative', days.period_start, days.day) AND days.day\n    AND (days.position = 2 OR {{date}})");
  }
  const tags = {};
  const use = metric => {
    const name = snippetName(metric, options);
    const tag = `snippet: ${name}`;
    tags[tag] = {id: tag, name: tag, 'display-name': name, type: 'snippet', 'snippet-name': name,
      'snippet-id': ids.get(`snippet:${metric}`) || 0};
    return `{{${tag}}}`;
  };
  for (const [alias, metric] of Object.entries(recipe.metrics || {})) {
    const pattern = new RegExp(`^([ \\t]*)([^\\n]+?)([ \\t]+AS[ \\t]+${alias}[ \\t]*,?[ \\t]*)$`, 'gmi');
    if ([...sql.matchAll(pattern)].length !== 1) throw new Error(`SQL output contract changed: ${recipe.key}.${alias}.`);
    const expression = Array.isArray(metric) ? `SAFE_DIVIDE(${metric.map(use).join(', ')})` : use(metric);
    sql = sql.replace(pattern, (_match, indent, _previous, suffix) => indent + expression + suffix);
  }
  const card = nativeCard(recipe, sql, options, table, metrics);
  Object.assign(card.dataset_query.native['template-tags'], tags);
  return card;
}
