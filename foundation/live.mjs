// Calculations come only from reporting_queries' versioned reader contract for the
// delivered Live table. Generate SQL in memory so the template keeps no metric formula,
// freshness rule or state logic of its own.
import {readFileSync} from 'node:fs';
import {modelColumnFormat} from '../src/formats.mjs';
export const liveReaders = JSON.parse(readFileSync(new URL('../contracts/live-hourly-v1/readers.json', import.meta.url), 'utf8'));
export const LIVE_TABLE = liveReaders.relation;
const columns = liveReaders.columns.map(column => column.name);
const roster = 'SELECT sm_store_id, store_name FROM `DATASET.dim_stores` WHERE TRUE [[AND {{store}}]]';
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
const comparison = (prefix = '') => `IF({{live_compare}} = 'yesterday', ${prefix}prior_day_value, ${prefix}prior_week_value)`;
const families = {orders: 'Live sales', sessions: 'Live sessions', ads: 'Live advertising'};
const familyMetrics = family => liveReaders.metrics.filter(metric => metric.family === family);
// A family's state is that of its first simple metric, which reads only that family.
const stateMetric = family => familyMetrics(family).find(metric => metric.type === 'simple');
const display = metric => ({column_title: metric.label, ...modelColumnFormat(metric.value_format).settings});
const common = {table: 'dim_stores', live: true, currencyBasis: 'source',
  description: 'Live · provisional. Each store keeps its own date, timezone and currency, and its figures run through the hour each source is captured to. Refresh this dashboard every minute while viewing it. Earlier dates read settled Core.',
  requires: {dim_stores: ['sm_store_id', 'store_name'], [LIVE_TABLE]: columns}};
export const liveQuestions = Object.entries(families).map(([family, name]) => ({
  ...common, key: 'live_' + family, name,
  columns: Object.fromEntries(familyMetrics(family).flatMap(metric => [
    [metric.name, display(metric)],
    ...(metric.comparisons.length ? [[metric.name + '__comparison', {...display(metric), column_title: metric.label + ' (comparison)'}]] : []),
  ])),
  // One row per store; each of the family's metrics a column, with its comparison through
  // the same part of the comparison day where it has one.
  sql: `WITH roster AS (${roster}), today AS (${reader('reader_today')})
    SELECT roster.store_name, today.sm_store_id, ANY_VALUE(today.date) AS date, ANY_VALUE(today.store_currency_code) AS currency_code,
      ${familyMetrics(family).flatMap(metric => [
        `MAX(IF(today.metric_name = ${sqlString(metric.name)}, today.value, NULL)) AS ${metric.name}`,
        ...(metric.comparisons.length ? [`MAX(IF(today.metric_name = ${sqlString(metric.name)}, ${comparison('today.')}, NULL)) AS ${metric.name}__comparison`] : []),
      ]).join(',\n      ')},
      MAX(IF(today.metric_name = ${sqlString(stateMetric(family).name)}, today.state, NULL)) AS state,
      MAX(IF(today.metric_name = ${sqlString(stateMetric(family).name)}, today.reason, NULL)) AS reason,
      MAX(IF(today.metric_name = ${sqlString(stateMetric(family).name)}, today.captured_through, NULL)) AS captured_through
    FROM today JOIN roster ON today.sm_store_id = roster.sm_store_id
    GROUP BY roster.store_name, today.sm_store_id ORDER BY roster.store_name, today.sm_store_id`,
}));
for (const [suffix, metric, measure] of [['', 'order_gross_revenue_after_discounts_summary', 'sales'], ['_orders', 'order_count_summary', 'order_count']]) {
  const definition = liveReaders.metrics.find(m => m.name === metric);
  const title = measure === 'sales' ? 'Cumulative gross after discounts' : 'Cumulative orders';
  liveQuestions.push({...common, key: 'live_pacing' + suffix,
    name: measure === 'sales' ? 'Sales pacing' : 'Orders pacing',
    display: 'line', settings: {'graph.dimensions': ['hour_start_at', 'sm_store_id'],
      'graph.metrics': ['cumulative_' + measure, 'comparison_cumulative_' + measure], 'graph.y_axis.title_text': title},
    // Keep store and absolute hour visible. A chart cannot combine different stores/currencies.
    columns: {['cumulative_' + measure]: {...display(definition), column_title: title},
      ['comparison_cumulative_' + measure]: {...display(definition), column_title: title + ' (comparison)'}},
    sql: `WITH roster AS (${roster}), curve AS (${reader('reader_hourly')})
      SELECT roster.store_name, curve.sm_store_id, curve.hour_start_at, curve.store_currency_code AS currency_code,
        FORMAT_TIMESTAMP('%H:%M %z', curve.hour_start_at, curve.store_timezone) AS hour_label,
        curve.cumulative_value AS cumulative_${measure},
        IF({{live_compare}} = 'yesterday', curve.prior_day_cumulative_value, curve.prior_week_cumulative_value) AS comparison_cumulative_${measure}
      FROM curve JOIN roster ON curve.sm_store_id = roster.sm_store_id
      WHERE curve.metric_name = ${sqlString(metric)} AND curve.cumulative_value IS NOT NULL
      ORDER BY curve.sm_store_id, curve.hour_start_at`,
  });
}
liveQuestions.push({...common, key: 'live_status', name: 'Live availability and freshness',
  description: common.description + ' Stores without Live are listed. A build older than the readers\' freshness window is stale, and unknown hours on the comparison day mean no comparison.',
  sql: `WITH roster AS (${roster}), today AS (${reader('reader_today')}),
    present AS (SELECT DISTINCT sm_store_id FROM ${live}),
    families AS (SELECT * FROM UNNEST([${Object.keys(families).map(family =>
      `STRUCT(${sqlString(family)} AS family, ${sqlString(stateMetric(family).name)} AS metric_name)`).join(', ')}]))
    SELECT roster.store_name, roster.sm_store_id, families.family,
      CASE WHEN present.sm_store_id IS NULL THEN 'not_enabled' ELSE COALESCE(today.state, 'unavailable') END AS state,
      CASE WHEN present.sm_store_id IS NULL THEN NULL ELSE COALESCE(today.reason, IF(today.state IS NULL, 'not_yet_captured', NULL)) END AS reason,
      today.captured_through, today.table_built_at, CURRENT_TIMESTAMP() AS queried_at
    FROM roster CROSS JOIN families
    LEFT JOIN present ON present.sm_store_id = roster.sm_store_id
    LEFT JOIN today ON today.sm_store_id = roster.sm_store_id AND today.metric_name = families.metric_name
    ORDER BY roster.store_name, families.family`,
});
