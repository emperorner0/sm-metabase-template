// Calculations come only from reporting_queries' versioned producer contract.
// Generate SQL in memory so neither template maintains copies of metric formulas.
import {readFileSync} from 'node:fs';
export const liveContract = JSON.parse(readFileSync(new URL('../contracts/live-data-v1/contract.json', import.meta.url), 'utf8'));
const relations = {orders: 'rpt_live_orders_hourly', sessions: 'rpt_live_sessions_hourly', ads: 'rpt_live_ad_performance_daily'};
const fields = relation => liveContract.schemas[relation].map(field => field.name);
const roster = 'SELECT sm_store_id, store_name FROM `DATASET.dim_stores` WHERE TRUE [[AND {{store}}]]';
const scoped = (relation, column = 'smcid') => `(SELECT * FROM \`DATASET.${relation}\` WHERE ${column} IN (SELECT sm_store_id FROM roster))`;
function reader(name, sources) {
  const values = {'literal.as_of': 'CURRENT_TIMESTAMP()', 'literal.grain': "'day'",
    'literal.days_ago': "IF({{live_compare}} = 'yesterday', 1, 7)",
    'array.channels': "IF({{live_channel}} = 'all', ARRAY<STRING>[], [{{live_channel}}])"};
  return liveContract.templates[name].replace(/`\$\{relation\.([a-z_]+)\}`/g, (_, key) => {
    if (!sources[key]) throw new Error(`Missing Live relation ${key}`);
    return sources[key];
  }).replace(/\$\{([a-z_.]+)\}/g, (_, key) => {
    if (!values[key]) throw new Error(`Missing Live value ${key}`);
    return values[key];
  });
}
const common = {table: 'dim_stores', live: true, currencyBasis: 'source',
  description: 'Live · provisional. Each store keeps its own date, timezone and currency. A recent check confirms availability, not completeness. Refresh this dashboard every minute while viewing it. Historical values use settled Core.',
  requires: {dim_stores: ['sm_store_id', 'store_name'], rpt_live_status: fields('rpt_live_status')}};
function today(family) {
  const daily = reader('reader_' + family, {status: scoped('rpt_live_status'), metrics: scoped(relations[family])});
  return family === 'ads' ? reader('reader_today_ads', {daily: '(' + daily + ')'}) : daily;
}
export const liveQuestions = Object.entries(relations).map(([family, relation]) => ({
  ...common, key: 'live_' + family, name: {orders: 'Live sales', sessions: 'Live sessions', ads: 'Live account-date spend'}[family],
  requires: {...common.requires, [relation]: fields(relation)},
  columns: Object.fromEntries(liveContract.metrics.filter(m => m.family === family).map(m => [m.column, {column_title: m.label, decimals: m.money ? 2 : 0}])),
  sql: `WITH roster AS (${roster}), daily AS (${today(family)}), summary AS (${reader('reader_summary_' + family, {daily: 'daily'})})
    SELECT roster.store_name, summary.* FROM summary JOIN roster ON summary.smcid = roster.sm_store_id
    WHERE date = CURRENT_DATE(reporting_timezone) ORDER BY roster.store_name, smcid`,
}));
for (const historical of [false, true]) for (const measure of ["sales", "orders"]) {
  const relation = historical ? 'obt_orders' : relations.orders;
  liveQuestions.push({...common, key: (historical ? 'live_pacing_history' : 'live_pacing') + (measure === 'orders' ? '_orders' : ''),
    name: `${historical ? 'Settled' : 'Today'} ${measure} pacing`,
    display: 'line', settings: {'graph.dimensions': ['hour_start_at', 'smcid'], 'graph.metrics': [measure === 'sales' ? 'cumulative_sales' : 'cumulative_order_count'], 'graph.y_axis.title_text': measure === 'sales' ? 'Cumulative gross after discounts' : 'Cumulative orders'},
    requires: {...common.requires, [relation]: historical ? ['sm_store_id', 'sm_order_key', 'order_processed_at', 'order_processed_at_local_datetime', 'order_net_revenue_before_refunds', 'is_order_sm_valid', 'sm_channel'] : fields(relation)},
    // Keep store and absolute hour visible. A chart cannot combine different stores/currencies.
    columns: {cumulative_sales: {column_title: 'Cumulative gross after discounts', decimals: 2}, cumulative_order_count: {column_title: 'Cumulative orders', decimals: 0}},
    sql: `WITH roster AS (${roster}), curve AS (${reader(historical ? 'reader_pacing_core_hourly' : 'reader_pacing_live_hourly',
      {status: scoped('rpt_live_status'), orders: scoped(relation, historical ? 'sm_store_id' : 'smcid')})})
      SELECT roster.store_name, curve.*, FORMAT_TIMESTAMP('%H:%M %z', hour_start_at, reporting_timezone) AS hour_label
      FROM curve JOIN roster ON curve.smcid = roster.sm_store_id ORDER BY smcid, hour_start_at`,
  });
}
liveQuestions.push({...common, key: 'live_mer', name: 'Provisional MER',
  description: common.description + ' Gross after discounts divided by spend; withheld for missing money, zero spend or incompatible date boundaries. The older spend capture is shown.',
  requires: {...common.requires, [relations.orders]: fields(relations.orders), [relations.ads]: fields(relations.ads)},
  columns: {provisional_mer: {column_title: 'Provisional MER', decimals: 2}},
  sql: `WITH roster AS (${roster}), sales AS (${today('orders')}), ads AS (${today('ads')}),
    ratios AS (${reader('reader_mer', {sales: 'sales', ads: 'ads'})})
    SELECT roster.store_name, ratios.* FROM ratios JOIN roster ON ratios.smcid = roster.sm_store_id
    JOIN sales USING(smcid,date) WHERE ratios.date = CURRENT_DATE(sales.reporting_timezone) ORDER BY ratios.smcid`,
});
liveQuestions.push({...common, key: 'live_status', name: 'Live availability and freshness',
  description: common.description + ' Stores without Live are explicitly listed. Status older than ten minutes is unknown. Missing historical confirmation means no comparison.',
  sql: `WITH roster AS (${roster}),
    latest_status AS (
      SELECT status.* FROM \`DATASET.rpt_live_status\` status
      WHERE status.smcid IN (SELECT sm_store_id FROM roster)
        AND (status.date = CURRENT_DATE(IF(status.metric_family = 'ads', COALESCE(status.source_timezone, status.reporting_timezone), status.reporting_timezone))
          OR (status.date = DATE_SUB(CURRENT_DATE(IF(status.metric_family = 'ads', COALESCE(status.source_timezone, status.reporting_timezone), status.reporting_timezone)), INTERVAL 1 DAY)
            AND status.checked_at BETWEEN TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 600 SECOND) AND TIMESTAMP_ADD(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)))
      QUALIFY ROW_NUMBER() OVER (PARTITION BY status.smcid, status.metric_family, status.source_system, status.source_account_id ORDER BY status.date DESC, status.checked_at DESC) = 1
    )
    SELECT roster.store_name, roster.sm_store_id,
      status.date, status.reporting_timezone, status.source_timezone, status.metric_family, status.source_system,
      CASE WHEN status.smcid IS NULL THEN 'not_enabled'
        WHEN status.checked_at IS NULL OR status.checked_at NOT BETWEEN TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 600 SECOND) AND TIMESTAMP_ADD(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND) THEN 'unknown'
        ELSE status.state END AS state,
      status.reason, status.checked_at, status.available_from, status.published_capture_started_at,
      status.core_confirmed_through, CURRENT_TIMESTAMP() AS queried_at
    FROM roster LEFT JOIN latest_status status ON status.smcid = roster.sm_store_id
    ORDER BY roster.store_name, status.metric_family, status.source_system`,
});
