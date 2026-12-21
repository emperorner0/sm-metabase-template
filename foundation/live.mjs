// Calculations come only from reporting_queries' versioned reader contract for the
// delivered Live table. Generate SQL in memory so the template keeps no metric formula,
// freshness rule or state logic of its own.
import {readFileSync} from 'node:fs';
import {modelColumnFormat} from '../src/formats.mjs';
export const liveReaders = JSON.parse(readFileSync(new URL('../contracts/live-hourly-v1/readers.json', import.meta.url), 'utf8'));
export const LIVE_TABLE = liveReaders.relation;
const columns = liveReaders.columns.map(column => column.name);
// Metabase groups lines by the visible series. Two stores can share a name.
const roster = `SELECT sm_store_id,
  IF(COUNT(*) OVER (PARTITION BY store_name) > 1, CONCAT(store_name, ' · ', sm_store_id), store_name) AS store_name
  FROM \`DATASET.dim_stores\` WHERE TRUE [[AND {{store}}]]`;
const live = `(SELECT * FROM \`DATASET.${LIVE_TABLE}\` WHERE sm_store_id IN (SELECT sm_store_id FROM roster))`;
function reader(name) {
  const values = {'literal.as_of': 'CURRENT_TIMESTAMP()',
    'array.channels': "IF({{live_channel}} = 'all', ARRAY<STRING>[], [{{live_channel}}])"};
  return liveReaders.templates[name].replace(/`\$\{relation\.([a-z_]+)\}`/g, (_, key) => {
    if (key !== 'live') throw new Error(`Missing Live relation ${key}`);
    return live;
  }).replace(/\$\{([a-z_.]+)\}/g, (_, key) => {
    if (!values[key]) throw new Error(`Missing Live value ${key}`);
    return values[key];
  });
}
const sqlString = value => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const comparison = (prefix, column = 'value') => `IF({{live_compare}} = 'yesterday', ${prefix}prior_day_${column}, ${prefix}prior_week_${column})`;
const COMPARISON_NAMES = {yesterday: 'Yesterday', last_week: 'Same weekday last week'};
const comparisonName = `IF({{live_compare}} = 'yesterday', ${sqlString(COMPARISON_NAMES.yesterday)}, ${sqlString(COMPARISON_NAMES.last_week)})`;
const sections = {orders: 'Sales', sessions: 'Sessions', ads: 'Advertising'};
const families = Object.fromEntries(Object.entries(sections).map(([family, section]) => [family, 'Live ' + section.toLowerCase()]));
const familyMetrics = family => liveReaders.metrics.filter(metric => metric.family === family);
// A family's state is that of its first simple metric, which reads only that family.
const stateMetric = family => familyMetrics(family).find(metric => metric.type === 'simple');
const display = metric => ({column_title: metric.label, ...modelColumnFormat(metric.value_format).settings});
// The short names the App Starter and the iPhone app give Live metrics, in the order they list
// them. A metric the contract adds later keeps its contract label, after these.
export const LIVE_LABELS = {
  order_gross_revenue_after_discounts_summary: 'Gross after discounts', order_count_summary: 'Orders',
  new_customer_order_count_summary: 'New customer orders', repeat_customer_order_count_summary: 'Repeat customer orders',
  average_order_value_gross: 'Average order value', order_gross_revenue_summary: 'Gross checkout sales',
  order_discounts_summary: 'Discounts', website_sessions_summary: 'Sessions',
  online_dtc_orders_per_website_session_summary: 'Online orders per session', total_ad_spend_summary: 'Ad spend',
  marketing_efficiency_ratio_gross_after_discounts_summary: 'Provisional MER', total_ad_impressions: 'Impressions',
  total_ad_clicks: 'Clicks', click_through_rate: 'Click-through rate', cost_per_click: 'Cost per click',
  cost_per_thousand_impressions: 'Cost per thousand impressions',
};
const order = name => (i => i < 0 ? Infinity : i)(Object.keys(LIVE_LABELS).indexOf(name));
const sameInputs = (a, b) => a.type === b.type && JSON.stringify(a.inputs) === JSON.stringify(b.inputs);
// Each family's metrics in list order. A metric that reads exactly the same inputs as one
// listed before it (total_ad_spend and total_ad_spend_summary) would only repeat its value.
export const listedMetrics = family => familyMetrics(family).sort((a, b) => order(a.name) - order(b.name))
  .filter((metric, i, sorted) => !sorted.slice(0, i).some(earlier => sameInputs(earlier, metric)));
// Text for one row's value in its contract format; money carries the row's own currency when known.
const formatted = field => `CASE listed.value_format
        WHEN 'currency' THEN IF(compared.store_currency_code IS NULL, FORMAT("%'.2f", ${field}), FORMAT("%s %'.2f", compared.store_currency_code, ${field}))
        WHEN 'percent' THEN FORMAT('%.2f%%', ${field} * 100)
        WHEN 'count' THEN FORMAT("%'d", CAST(ROUND(${field}) AS INT64))
        ELSE FORMAT('%.2f', ${field}) END`;
const common = {table: 'dim_stores', live: true, currencyBasis: 'source',
  description: 'Live · provisional. Each store keeps its own date, timezone and currency, and its figures run through the hour each source is captured to. Refresh this dashboard every minute while viewing it. Earlier dates read settled Core.',
  requires: {dim_stores: ['sm_store_id', 'store_name'], [LIVE_TABLE]: columns}};
const LEAD = 'order_gross_revenue_after_discounts_summary';
const metricDefinition = name => liveReaders.metrics.find(metric => metric.name === name);
// One store's figures large, each against the same hours of the comparison day. A number card
// shows one row, so it installs only where the Store filter takes one store.
export const liveQuestions = [{...common, key: 'live_headline', name: 'Gross after discounts today', oneStore: true,
  display: 'smartscalar', settings: liveScalar('gross_after_discounts'),
  columns: {gross_after_discounts: {...display(metricDefinition(LEAD)), column_title: 'Gross after discounts'},
    comparison_gross_after_discounts: {...display(metricDefinition(LEAD)), column_title: 'Gross after discounts (comparison)'},
    orders: {...display(metricDefinition('order_count_summary')), column_title: 'Orders'},
    comparison_orders: {...display(metricDefinition('order_count_summary')), column_title: 'Orders (comparison)'}},
  sql: `WITH roster AS (${roster}), today AS (${reader('reader_today')})
    SELECT ANY_VALUE(today.date) AS date, ANY_VALUE(today.store_currency_code) AS currency_code,
      MAX(IF(today.metric_name = ${sqlString(LEAD)}, today.value, NULL)) AS gross_after_discounts,
      MAX(IF(today.metric_name = ${sqlString(LEAD)}, ${comparison('today.')}, NULL)) AS comparison_gross_after_discounts,
      MAX(IF(today.metric_name = 'order_count_summary', today.value, NULL)) AS orders,
      MAX(IF(today.metric_name = 'order_count_summary', ${comparison('today.')}, NULL)) AS comparison_orders
    FROM today JOIN roster ON today.sm_store_id = roster.sm_store_id
    GROUP BY today.sm_store_id`,
  variants: [{key: 'live_headline_orders', name: 'Orders today', display: 'smartscalar', settings: liveScalar('orders')}]}];
function liveScalar(column) {
  return {'scalar.field': column, 'scalar.comparisons': [{id: 'comparison', type: 'anotherColumn',
    column: 'comparison_' + column, label: 'comparison day'}]};
}
// Pacing: today's running total by hour, with the comparison day's over the same hours dashed.
// With several stores in scope, one line per store and no comparison: a chart cannot hold
// several stores' comparisons apart.
for (const [suffix, metric, measure] of [['', LEAD, 'sales'], ['_orders', 'order_count_summary', 'order_count']]) {
  const title = measure === 'sales' ? 'Gross after discounts so far' : 'Orders so far';
  const dashed = {'line.style': 'dashed'};
  liveQuestions.push({...common, key: 'live_pacing' + suffix,
    name: measure === 'sales' ? 'Sales pacing' : 'Orders pacing',
    // The store's own clock hour: the reader keeps one row per local hour, so a label names its point.
    display: 'line', settings: {'graph.dimensions': ['hour', 'series'], 'graph.metrics': ['cumulative_' + measure],
      'graph.x_axis.scale': 'ordinal', 'graph.x_axis.title_text': 'Hour (store time)', 'graph.y_axis.title_text': title,
      series_settings: {Today: {title: 'Today'}, [COMPARISON_NAMES.yesterday]: dashed, [COMPARISON_NAMES.last_week]: dashed}},
    columns: {['cumulative_' + measure]: {...display(metricDefinition(metric)), decimals: 0, column_title: title},
      series: {column_title: 'Line'}, hour: {column_title: 'Hour'}},
    sql: `WITH roster AS (${roster}), curve AS (${reader('reader_hourly')}),
      scope AS (SELECT COUNT(*) > 1 AS several FROM roster)
      SELECT FORMAT_DATETIME('%H:%M', curve.hour_start_local_datetime) AS hour, line.series, line.value AS cumulative_${measure},
        roster.store_name, curve.sm_store_id, curve.store_currency_code AS currency_code, curve.hour_start_at
      FROM curve JOIN roster ON curve.sm_store_id = roster.sm_store_id CROSS JOIN scope
      CROSS JOIN UNNEST([
        STRUCT(IF(scope.several, roster.store_name, 'Today') AS series, curve.cumulative_value AS value),
        STRUCT(${comparisonName}, IF(scope.several, NULL, ${comparison('curve.', 'cumulative_value')}))
      ]) AS line
      WHERE curve.metric_name = ${sqlString(metric)} AND curve.cumulative_value IS NOT NULL AND line.value IS NOT NULL
      ORDER BY hour, curve.sm_store_id, line.series`,
  });
}
// One row per metric: Today, its change and the comparison day through the same hours, as text
// in each metric's format. Several stores in scope name the store on each row. A section's
// state is its sources', which the availability card shows; each row keeps it as `note`.
const LIST_COLUMNS = ['metric', 'today_value', 'change', 'comparison_value', 'note',
  'store_name', 'sm_store_id', 'metric_name', 'currency_code', 'value', 'comparison'];
liveQuestions.push(...Object.entries(families).map(([family, name]) => ({
  ...common, key: 'live_' + family, name,
  settings: {'table.columns': LIST_COLUMNS.map(column => ({name: column, enabled: LIST_COLUMNS.indexOf(column) < 4})),
    'table.pagination': false, 'table.column_widths': [150, 105, 72, 105]},
  columns: {metric: {column_title: 'Metric', text_wrapping: true}, today_value: {column_title: 'Today'},
    change: {column_title: 'Change', number_style: 'percent', decimals: 1}, comparison_value: {column_title: 'Comparison'},
    note: {column_title: 'Note'}},
  sql: `WITH roster AS (${roster}), today AS (${reader('reader_today')}),
    scope AS (SELECT COUNT(*) > 1 AS several FROM roster),
    listed AS (SELECT * FROM UNNEST([${listedMetrics(family).map((metric, i) =>
      `STRUCT(${i + 1} AS position, ${sqlString(metric.name)} AS metric_name, ${sqlString(LIVE_LABELS[metric.name] ?? metric.label)} AS label, ${sqlString(metric.value_format)} AS value_format)`).join(',\n      ')}]))
    SELECT IF(scope.several, CONCAT(roster.store_name, ' · ', listed.label), listed.label) AS metric,
      ${formatted('compared.value')} AS today_value,
      IF(compared.comparison > 0, SAFE_DIVIDE(compared.value - compared.comparison, compared.comparison), NULL) AS change,
      ${formatted('compared.comparison')} AS comparison_value,
      IF(compared.state = 'ready', NULL, CONCAT(compared.state, IFNULL(CONCAT(' · ', compared.reason), ''))) AS note,
      roster.store_name, compared.sm_store_id, compared.metric_name, compared.store_currency_code AS currency_code,
      compared.value, compared.comparison
    FROM (SELECT *, ${comparison('')} AS comparison FROM today) AS compared
    JOIN roster ON compared.sm_store_id = roster.sm_store_id
    JOIN listed ON listed.metric_name = compared.metric_name CROSS JOIN scope
    ORDER BY roster.store_name, compared.sm_store_id, listed.position`,
})));
const STATUS_COLUMNS = ['store_name', 'section', 'state', 'reason', 'captured_through', 'table_built_at', 'sm_store_id', 'family', 'queried_at'];
liveQuestions.push({...common, key: 'live_status', name: 'Live availability and freshness',
  settings: {'table.columns': STATUS_COLUMNS.map(column => ({name: column, enabled: STATUS_COLUMNS.indexOf(column) < 6})),
    'table.pagination': false},
  columns: {section: {column_title: 'Section'}, state: {column_title: 'State'}, reason: {column_title: 'Reason'},
    captured_through: {column_title: 'Captured through'}, table_built_at: {column_title: 'Built at'}, queried_at: {column_title: 'Queried at'}},
  description: common.description + ' Stores without Live are listed. A build older than the readers\' freshness window is stale, and unknown hours on the comparison day mean no comparison.',
  sql: `WITH roster AS (${roster}), today AS (${reader('reader_today')}),
    present AS (SELECT DISTINCT sm_store_id FROM ${live}),
    families AS (SELECT * FROM UNNEST([${Object.entries(sections).map(([family, section], i) =>
      `STRUCT(${i + 1} AS position, ${sqlString(family)} AS family, ${sqlString(section)} AS section, ${sqlString(stateMetric(family).name)} AS metric_name)`).join(', ')}]))
    SELECT roster.store_name, families.section,
      CASE WHEN present.sm_store_id IS NULL THEN 'not_enabled' ELSE COALESCE(today.state, 'unavailable') END AS state,
      CASE WHEN present.sm_store_id IS NULL THEN NULL ELSE COALESCE(today.reason, IF(today.state IS NULL, 'not_yet_captured', NULL)) END AS reason,
      today.captured_through, today.table_built_at, roster.sm_store_id, families.family, CURRENT_TIMESTAMP() AS queried_at
    FROM roster CROSS JOIN families
    LEFT JOIN present ON present.sm_store_id = roster.sm_store_id
    LEFT JOIN today ON today.sm_store_id = roster.sm_store_id AND today.metric_name = families.metric_name
    ORDER BY roster.store_name, roster.sm_store_id, families.position`,
});
