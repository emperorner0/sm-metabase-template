import {liveQuestions} from './live.mjs';
// The SourceMedium foundation: every question, the dashboards that hold them, and how
// their columns display. This file and foundation/sql/ are the parts to edit when you
// change what the template installs; docs/customize.md walks through it.
//
// Keys are identities. An installed Metabase object carries its key in its ownership
// line, so renaming a key creates a new object and leaves the old one behind as
// "retained". Rename `name`, never `key`.
/**
 * The catalog's valid sales channels: summary order measures count only these rows
 * (`order_net_revenue_summary` and `order_count_summary` in dashboard-metrics-v1).
 * Spend, sessions and clicks count every row. tests/sql.test.mjs checks this list
 * against contracts/dashboard-metrics-v1 and every summary SQL file against it.
 */
export const VALID_SALES_CHANNELS = ['online_dtc', 'amazon', 'retail', 'wholesale', 'tiktok_shop', 'walmart.com', 'target.com', 'ebay', 'etsy', 'shopify_marketplace_connect_unknown_marketplace'];
/** Their display names, as foundation/sql/include/channel_name.sql and the App Starter show them. */
export const CHANNEL_NAMES = {online_dtc: 'Online DTC', amazon: 'Amazon', retail: 'Retail', wholesale: 'Wholesale', tiktok_shop: 'TikTok Shop',
  'walmart.com': 'Walmart.com', 'target.com': 'Target.com', ebay: 'eBay', etsy: 'Etsy',
  shopify_marketplace_connect_unknown_marketplace: 'Shopify Marketplace Connect (unknown marketplace)'};

// Summary metrics shared by the executive questions. Each alias is one output line in
// the question's SQL, which the installer swaps for the catalog's shared SQL snippet.
const summaryMetrics = {
  net_revenue: 'order_net_revenue_summary', summary_orders: 'order_count_summary',
  net_revenue_per_summary_order: ['order_net_revenue_summary', 'order_count_summary'],
  ad_spend: 'total_ad_spend_summary', mer: 'marketing_efficiency_ratio_summary',
};
const paidMetrics = {
  ad_spend: 'total_ad_spend', impressions: 'total_ad_impressions', clicks: 'total_ad_clicks',
  platform_conversions: 'platform_reported_conversions', platform_revenue: 'platform_reported_revenue',
  platform_roas: 'platform_return_on_ad_spend', cost_per_platform_conversion: 'platform_cost_per_conversion',
  click_through_rate: 'click_through_rate',
};
// Both views read the same campaign aggregates before classification or ranking.
const campaignMetrics = {...paidMetrics, cost_per_click: ['total_ad_spend', 'total_ad_clicks']};
const pick = (metrics, ...aliases) => Object.fromEntries(aliases.map(alias => [alias, metrics[alias]]));

export const SUMMARY = 'rpt_executive_summary_daily';
const ADS = 'rpt_ad_performance_daily';
const ASSETS = 'rpt_ad_creative_assets';
const ORDERS = 'obt_orders';
const ORDER_LINES = 'obt_order_lines';
// The order-line columns the product questions read beyond the table's always-present ones.
const PRODUCT_COLUMNS = ['product_variant_id', 'product_variant_title', 'primary_product_image_url', 'order_line_product_cost', 'sku'];
const COHORTS = 'rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters';
const DICTIONARY = 'dim_data_dictionary';
const PROCESSED = 'order_processed_at_local_datetime';
// The columns the store and shipping questions read beyond their tables' always-present ones.
const STORE_ROSTER = {dim_stores: ['sm_store_id', 'store_name', 'store_currency_code', 'brand_name', 'store_logo_url']};
const SHIPPING = {[ORDERS]: ['order_shipping_country_code', 'order_shipping_state', 'is_order_sm_valid']};

/**
 * Each source table a dashboard reads: what the availability cards call its data, and the connector a
 * merchant connects for it, as the Connect action names it. A tab's availability card lists every
 * table its questions read, published or not, so every such table needs an entry here.
 */
export const SOURCES = {
  rpt_live_executive_summary_hourly: ["Live activity", "Live data"],
  [SUMMARY]: ['Commerce summary', 'your store'], [ADS]: ['Paid marketing', 'your ad platforms'],
  [ASSETS]: ['Creative assets', 'your ad platforms'], dim_stores: ['Store details', 'your store'],
  [ORDERS]: ['Orders', 'your store'], [ORDER_LINES]: ['Order items', 'your store'], [COHORTS]: ['Retention', 'your store'],
  fct_order_attribution_signals: ['Attribution', 'your store'],
  rpt_ad_attribution_performance_daily: ['Ad attribution', 'your ad platforms'],
  obt_purchase_journeys_with_mta_models: ['Customer journeys', 'event tracking'],
  rpt_subscriptions_performance_daily: ['Subscription activity', 'your subscription platform'],
  rpt_subscription_signup_cohort_retention: ['Subscriber cohorts', 'your subscription platform'],
  dim_subscriptions: ['Subscription schedules', 'your subscription platform'],
  obt_subscription_charges: ['Subscription billing', 'your subscription platform'],
  obt_subscriptions: ['Subscription records', 'your subscription platform'],
  rpt_shopify_order_fulfillment: ['Fulfillment', 'Shopify'], rpt_fulfillment_backlog_daily: ['Fulfillment backlog history', 'Shopify'],
  obt_inventory_positions: ['Inventory', 'your store or inventory system'],
  obt_customer_support_tickets: ['Customer service', 'your help desk'],
  obt_customer_support_ticket_messages: ['Support messages', 'your help desk'],
  rpt_support_backlog_daily: ['Support backlog history', 'your help desk'],
};

/**
 * Starting points for common questions (smstack specs/26q4/template-reports-spec.md §6). A preset
 * is a destination dashboard plus fixed filter values: never a query, formula or layout of its
 * own, and every filter stays the viewer's to change. The IDs are the App Starter's, so the two
 * lists stay in step. Presets that open one dashboard set the same filters, writing out a value
 * the dashboard would default to, so a click never keeps a value from the previous view.
 */
export const presets = [
  {id: 'weekly-review', name: 'Weekly review', question: 'What changed last week?',
    dashboard: 'dashboard:summary', set: {date: 'past1weeks', compare: 'previous', compare2: 'last_year'}},
  {id: 'monthly-review', name: 'Monthly review', question: 'How did last month compare?',
    dashboard: 'dashboard:summary', set: {date: 'past1months', compare: 'previous', compare2: 'last_year'}},
  {id: 'channel-contribution', name: 'Channel contribution', question: 'Which sales channels drove the change?',
    dashboard: 'dashboard:summary', set: {date: 'past28days', compare: 'previous', compare2: 'last_year'}},
  {id: 'operating-scorecard', name: 'Operating scorecard', question: 'Which operating measures moved?',
    dashboard: 'dashboard:performance', set: {grain: 'week'}},
  {id: 'store-portfolio', name: 'Store portfolio', question: 'Which stores need attention?',
    dashboard: 'dashboard:stores', set: {}},
  {id: 'paid-efficiency', name: 'Paid efficiency', question: 'How are spend and platform outcomes changing?',
    dashboard: 'dashboard:paid', set: {breakdown: 'platform'}},
  {id: 'creative-spend', name: 'Creative spend', question: 'Where is creative spend concentrated?',
    dashboard: 'dashboard:creatives', set: {creative_sort: 'spend'}},
  {id: 'creative-formats', name: 'Creative formats', question: 'Which formats and launch weeks differ?',
    dashboard: 'dashboard:creatives', set: {creative_sort: 'spend'}},
  {id: 'product-gainers', name: 'Product gainers', question: 'Which products gained revenue?',
    dashboard: 'dashboard:product', set: {product_rank: 'net_revenue', product_ranking: 'gainers'}},
  {id: 'product-profit', name: 'Product profit', question: 'Which products lost gross profit?',
    dashboard: 'dashboard:product', set: {product_rank: 'gross_profit', product_ranking: 'decliners'}},
  {id: 'refund-concentration', name: 'Refund concentration', question: 'Where are refunds concentrated?',
    dashboard: 'dashboard:product', set: {product_rank: 'refunds', product_ranking: 'largest'}},
  {id: 'cohort-health', name: 'Cohort health', question: 'Are newer cohorts retaining better at the same age?',
    dashboard: 'dashboard:retention', set: {}},
  {id: 'geography-mix', name: 'Geography mix', question: 'Which locations changed?',
    dashboard: 'dashboard:geography', set: {}},
  {id: 'subscription-health', name: 'Subscription health', question: 'Did starts outpace cancellations last week?',
    dashboard: 'dashboard:subscriptions', set: {date: 'past1weeks'}},
  {id: 'inventory-priorities', name: 'Inventory priorities', question: 'Which items have the fewest units available?',
    dashboard: 'dashboard:inventory', set: {}},
  {id: 'fulfillment-queue', name: 'Fulfillment queue', question: 'Which Shopify orders have waited longest?',
    dashboard: 'dashboard:fulfillment', set: {}},
  {id: 'support-queue', name: 'Support queue', question: 'Which open tickets should we review first?',
    dashboard: 'dashboard:customer_service', set: {date: 'past7days'}},
  {id: 'attribution-mix', name: 'Attribution mix', question: 'Which primary channels account for the most orders?',
    dashboard: 'dashboard:attribution', set: {date: 'past28days'}},
];

// One Start here card per destination, on that dashboard's source table and the columns it
// requires, so the card is left out with the dashboard it opens.
const SUBSCRIPTIONS_SOURCE = {rpt_subscriptions_performance_daily: ['sm_store_id', 'date', 'subscriptions_active', 'subscriptions_new',
      'subscriptions_cancelled','subscriptions_cancelled_passive']};
const inventoryFields = ['sm_store_id', 'source_system', 'inventory_quantity_available', 'inventory_location_type',
  'is_inventory_default_total_eligible', 'is_inventory_quantity_eligible'];
const INVENTORY_SOURCE = {obt_inventory_positions: [...inventoryFields, 'sku', 'product_title', 'inventory_location_name',
  'inventory_snapshot_at', 'sm_inventory_position_key']};
const FULFILLMENT_SOURCE = {rpt_shopify_order_fulfillment: ['sm_store_id', 'order_id', 'order_name', 'order_created_at',
      'order_product_titles_csv', 'order_fulfillment_status', 'fulfillable_quantity']};
const CUSTOMER_SERVICE_SOURCE = {obt_customer_support_tickets: ['sm_store_id', 'sm_ticket_key', 'ticket_status', 'ticket_created_at','ticket_priority','ticket_assignee_full_name', 'is_ticket_spam']};
// The worklists also read the fields they filter and link by; a warehouse without them keeps
// its other commerce cards.
const FULFILLMENT_QUEUE_SOURCE = {rpt_shopify_order_fulfillment: [...FULFILLMENT_SOURCE.rpt_shopify_order_fulfillment, 'order_admin_url']};
const SUPPORT_QUEUE_SOURCE = {obt_customer_support_tickets: [...CUSTOMER_SERVICE_SOURCE.obt_customer_support_tickets, 'ticket_id',
  'ticket_subject', 'ticket_assignee_team_name', 'ticket_communication_channel', 'ticket_url']};
const INVENTORY_QUEUE_SOURCE = {obt_inventory_positions: [...INVENTORY_SOURCE.obt_inventory_positions, 'product_variant_title',
  'inventory_quantity_on_hand', 'inventory_quantity_committed', 'inventory_quantity_incoming']};
const ELIGIBLE_ORDERS_SOURCE = {obt_orders: ['sm_store_id','sm_order_key','order_processed_at_local_datetime','is_order_sm_valid']};
const ATTRIBUTION_SOURCE = {...ELIGIBLE_ORDERS_SOURCE, fct_order_attribution_signals: ['sm_store_id', 'sm_order_key', 'sm_marketing_channel', 'sm_utm_final_source_priority', 'order_processed_at', 'order_processed_at_local_datetime']};
const JOURNEY_SOURCE = {
  obt_orders: [...ELIGIBLE_ORDERS_SOURCE.obt_orders,'sm_channel','sm_valid_order_index','is_recurring_subscription_order'],
  obt_purchase_journeys_with_mta_models: ['sm_store_id','purchase_sm_order_key','purchase_local_datetime','sm_event_name',
    'dimension_value','days_to_conversion','first_touch_conversion_impact','linear_conversion_impact','last_touch_conversion_impact'],
};
const SIGNAL_FIELDS = ['sm_store_id', 'sm_order_key', PROCESSED, 'sm_utm_final_source_priority',
  'sm_marketing_channel', 'evidence_type', 'evidence_source'];
const ORDER_EVIDENCE_FIELDS = [...SIGNAL_FIELDS, 'sm_utm_source', 'sm_utm_medium', 'sm_attribution_inference_method'];
// include/signals_selected reads the UTC partition column as well as the store-local day.
const JOURNEY_EVIDENCE = {...JOURNEY_SOURCE, fct_order_attribution_signals: [...SIGNAL_FIELDS, 'order_processed_at', 'attribution_signal_parsed']};
const journey = {table: 'obt_orders', date: 'order_processed_at_local_datetime', dateAlias: 'selected_calendar.date', requires: JOURNEY_SOURCE};
const MTA_ORDERS = [...ELIGIBLE_ORDERS_SOURCE.obt_orders, 'sm_channel', 'sm_valid_order_index', 'is_recurring_subscription_order',
  'is_first_subscription_order', 'sm_order_type', 'sm_zero_party_attribution_source', 'sm_order_referrer_domain',
  'sm_order_landing_page', 'sm_utm_source_medium', 'sm_utm_campaign', 'order_net_revenue'];
// What include/mta_health_orders reads: valid Online DTC orders and their tracked journeys.
const MTA_HEALTH = {table: 'obt_orders', date: 'order_processed_at_local_datetime', dateAlias: 'selected_calendar.date',
  requires: {obt_orders: MTA_ORDERS,
    obt_purchase_journeys_with_mta_models: ['sm_store_id', 'purchase_sm_order_key', 'purchase_local_datetime', 'sm_event_name', 'source_system',
      'sm_is_purchase_attributable_by', 'is_valid_touch', 'dimension_value', 'attribution_metadata']}};
// What include/billing_states reads; every question that includes it requires all of it.
const BILLING_SOURCE = {obt_subscription_charges: ['sm_store_id', 'charge_id', 'charge_currency_code', 'charge_amount', 'charge_scheduled_date', 'charge_retry_at', 'charge_error_type', 'charge_status', 'is_failed', 'reporting_timezone']};
// The ticket fields a closed ticket needs (foundation/sql/include/closed_ticket.sql).
const AGENT_REPLY_FIELDS = ['sm_store_id', 'sm_ticket_key', 'is_message_from_agent', 'is_message_public', 'message_sent_at'];
const CLOSED_TICKET_FIELDS = ['sm_store_id', 'ticket_closed_at_local_datetime', 'ticket_status', 'ticket_closed_at', 'is_ticket_spam'];
const START = [
  {key: 'start_summary', name: 'Executive summary', dashboard: 'dashboard:summary', table: SUMMARY},
  {key: 'start_performance', name: 'Performance tables', dashboard: 'dashboard:performance', table: SUMMARY},
  {key: 'start_stores', name: 'All stores', dashboard: 'dashboard:stores', table: SUMMARY, requires: STORE_ROSTER,
    several: true},
  {key: 'start_paid', name: 'Paid marketing', dashboard: 'dashboard:paid', table: ADS},
  {key: 'start_creatives', name: 'Creatives', dashboard: 'dashboard:creatives', table: ADS,
    requires: {[ADS]: ['ad_creative_id', 'ad_creative_format']}},
  {key: 'start_product', name: 'Products', dashboard: 'dashboard:product', table: ORDER_LINES,
    requires: {[ORDER_LINES]: PRODUCT_COLUMNS}},
  {key: 'start_retention', name: 'Retention', dashboard: 'dashboard:retention', table: COHORTS},
  {key: 'start_geography', name: 'Geography', dashboard: 'dashboard:geography', table: ORDERS, requires: SHIPPING},
  {key: 'start_subscriptions', name: 'Subscription health', dashboard: 'dashboard:subscriptions', table: 'rpt_subscriptions_performance_daily', requires: SUBSCRIPTIONS_SOURCE},
  {key: 'start_inventory', name: 'Inventory priorities', dashboard: 'dashboard:inventory', table: 'obt_inventory_positions', requires: INVENTORY_SOURCE},
  {key: 'start_fulfillment', name: 'Fulfillment queue', dashboard: 'dashboard:fulfillment', table: 'rpt_shopify_order_fulfillment', requires: FULFILLMENT_SOURCE},
  {key: 'start_customer_service', name: 'Support queue', dashboard: 'dashboard:customer_service', table: 'obt_customer_support_tickets', requires: CUSTOMER_SERVICE_SOURCE},
  {key: 'start_attribution', name: 'Attribution mix', dashboard: 'dashboard:attribution', table: 'obt_orders', requires: ATTRIBUTION_SOURCE},
];
const startEntry = key => START.find(entry => entry.key === key);
const presetFilters = entry => Object.keys(presets.find(p => p.dashboard === entry.dashboard).set);

/** A Start here card's rows: each preset's ID, name and question, then the filter values it sets. */
export function presetRows(key) {
  const entry = startEntry(key);
  return presets.filter(p => p.dashboard === entry.dashboard).map(p => ({preset_id: p.id, preset: p.name,
    preset_question: p.question, ...Object.fromEntries(presetFilters(entry).map(id => [`set_${id}`, p.set[id]]))}));
}

// Literal rows in a static UNNEST: the card reads no table, so it costs no warehouse scan. Each
// row carries its place in the list, which keeps the registry's order.
function presetSql(key) {
  const literal = value => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  const rows = presetRows(key);
  const columns = Object.keys(rows[0]);
  return `-- Generated from presets in foundation/questions.mjs: one row per preset, from literals.
SELECT ${columns.join(', ')}
FROM UNNEST([
${rows.map((row, i) => `  STRUCT(${[`${i + 1} AS position`, ...columns.map(c => `${literal(row[c])} AS ${c}`)].join(', ')})`).join(',\n')}
])
ORDER BY position
`;
}

// A number card with the change against Compare with and Second comparison, read from the
// question's compare_<column> and compare2_<column> outputs.
const scalar = column => ({'scalar.field': column, 'scalar.comparisons': [
  {id: 'compare', type: 'anotherColumn', column: `compare_${column}`, label: 'first comparison'},
  {id: 'compare2', type: 'anotherColumn', column: `compare2_${column}`, label: 'second comparison'}]});
const previousPeriod = (column, lowerIsBetter = false) => ({
  'scalar.field': column,
  'scalar.comparisons': [{id: 'previous', type: 'anotherColumn', column: 'compare_' + column, label: 'previous period'}],
  'scalar.switch_positive_negative': lowerIsBetter,
});
// A number card with no comparison, for a measure whose rise is neither good nor bad.
// Metabase colors a comparison green when it rose and red when it fell, and has no neutral
// color, so the measure shows its value alone, as the App Starter leaves it uncolored.
const neutralScalar = column => ({'scalar.field': column});
// A daily line with the Compare with period dashed beside it, day for day.
const trendLine = (column, title) => ({'graph.dimensions': ['date'], 'graph.metrics': [column, `compare_${column}`],
  'graph.x_axis.title_text': 'Date', 'graph.y_axis.title_text': title, 'graph.y_axis.auto_split': false,
  series_settings: {[column]: {title}, [`compare_${column}`]: {title: `${title} (comparison)`, 'line.style': 'dashed'}}});
// Green when a change column rose and red when it fell, for measures where higher is
// better. Spend and mixed-measure columns (Revenue and deductions, product rankings that
// can rank refunds) stay uncolored: a rise there is neither good nor bad on its own. The
// sign stays in the number, so color is never the only cue.
const UP = '#84BB4C';
const DOWN = '#ED6E6E';
const changeColors = (...columns) => ({'table.column_formatting': [
  {id: 0, columns, type: 'single', operator: '>', value: 0, color: UP, highlight_row: false},
  {id: 1, columns, type: 'single', operator: '<', value: 0, color: DOWN, highlight_row: false}]});
// A table showing only some of its question's columns, in SQL order.
const showing = (all, shown = all) => ({'table.columns': all.map(name => ({name, enabled: shown.includes(name)}))});
const BUSINESS = ['period', 'net_revenue', 'net_revenue_difference','net_revenue_change', 'summary_orders', 'net_revenue_per_summary_order', 'ad_spend', 'mer', 'sessions',
  'gross_revenue', 'discounts', 'demand_before_returns', 'refunds', 'spend_per_order', 'spend_per_session', 'spend_share_of_revenue',
  'new_revenue', 'new_orders', 'new_revenue_per_order', 'repeat_revenue', 'repeat_orders', 'repeat_revenue_per_order',
  'repeat_share_of_revenue', 'days_with_rows'];
const MONTHS = [...Array(12).keys()];
const MATRIX = ['cohort', 'cohort_size', ...MONTHS.map(m => `rate_month_${m}`), ...MONTHS.map(m => `value_month_${m}`), 'last_elapsed_month'];
const heat = prefix => ({'table.column_formatting': [{id: 0, columns: MONTHS.map(m => `${prefix}_month_${m}`), type: 'range',
  colors: ['#509EE310', '#509EE399'], min_type: null, max_type: null, operator: '=', value: '', color: '#509EE3', highlight_row: false}]});
const ORDER_COLUMNS = ['order_name', 'net_revenue', 'payment_status', 'processed_at', 'channel', 'store_id', 'order_type', 'is_valid',
  'cart_units', 'source_medium', 'country', 'region', 'order_key'];
const CAMPAIGN_COLUMNS = ['campaign_name','ad_spend_difference','roas_difference','ad_spend','platform_roas','platform_conversions','review',
  'ad_platform','platform_revenue','impressions','clicks','click_through_rate','cost_per_click','cost_per_platform_conversion',
  'ad_account_id','ad_campaign_id','source_system'];
const image = {view_as: 'image'};
const link = {view_as: 'link', link_text: 'Open'};

const headings = titles => Object.fromEntries(Object.entries(titles).map(([name, column_title]) => [name, {column_title}]));
// The selected measure can be money or units. Keep numeric values in exports.
const productDisplay = ['product_title', 'selected_display', 'change_display', 'ranked_measure', 'variant_title',
  'period_presence', 'prior_display', 'value_change', 'share_of_total', 'refund_rate', 'missing_cost_lines', 'zero_cost_lines', 'image_url'];
const productTable = {
  settings: {...showing([...productDisplay, 'value', 'compare_value', 'value_difference'], productDisplay), 'table.column_widths': [136, 100, 96]},
  columns: {image_url: image, product_title: {column_title: 'Product', text_wrapping: true},
    ...headings({selected_display: 'Selected', change_display: 'Change', prior_display: 'Comparison',
      ranked_measure: 'Measure', period_presence: 'Observed in'})},
};
const queueAgeChart = (label, ageLabel) => ({
  'graph.dimensions': ['age_band'], 'graph.metrics': ['queue_records'],
  'graph.x_axis.title_text': ageLabel, 'graph.y_axis.title_text': label,
  series_settings: {queue_records: {title: label}},
});

/**
 * One entry per saved question. The SQL is foundation/sql/<key>.sql; a line
 * `-- @include name` there stands for foundation/sql/include/<name>.sql. A `literal`
 * question (Start here) carries generated `sql` instead and reads no table.
 *
 * - `table` is the source; `date` is the column the Date filter maps to. `metadata`
 *   questions read the metadata dataset (written METADATA in the SQL) instead.
 * - The filters a question takes are the ones its SQL names as {{id}}, from
 *   src/filters.mjs; a dashboard shows the filters its cards take.
 * - `metrics` maps an output alias to a catalog metric (or a [numerator, denominator]
 *   ratio). The installer swaps that output line for the catalog's SQL snippet, so the
 *   question follows SourceMedium's published definition.
 * - `requires` lists other tables the SQL joins, with the columns it reads; a question
 *   whose tables are not synced is reported unavailable instead of failing in Metabase.
 * - `variants` are extra cards on the same SQL with another visualization.
 * - `several` content compares stores; a warehouse with one store does not install it.
 * - `oneStore` content shows one store's figures; it installs only where the Store filter takes one
 *   store (`--store`, or a warehouse with one store).
 * - `columns` sets column display (an image or link) by output name.
 * - `dateAlias` applies the Date filter to that column of the SQL (a calendar day the SQL derives)
 *   instead of the table's `date` column. `dateField` names a DATE column on another table that types
 *   the filter, for a source with only TIMESTAMP columns: Metabase then compares calendar days.
 * - `experimental` questions read their table from the dataset the data dictionary documents it in
 *   (the tenant's experimental dataset), written EXPERIMENTAL in the SQL.
 * - `hideWhenEmpty` hides the card on its own dashboard when it returns no rows. Only for SQL with no
 *   Date filter that returns a row whenever its source has rows in scope, so an empty result means
 *   the source is not published there; everything else keeps Metabase's "No results".
 */
const MTA_JOURNEYS = 'obt_purchase_journeys_with_mta_models';
// The journey fields foundation/sql/include/mta_journeys.sql reads.
const MTA_FIELDS = ['sm_store_id', 'purchase_local_datetime', 'purchase_sm_order_key', 'sm_event_name', 'purchase_order_revenue',
  'dimension_value', 'first_touch_revenue_impact', 'last_touch_revenue_impact', 'linear_revenue_impact', 'first_touch_conversion_impact',
  'last_touch_conversion_impact', 'linear_conversion_impact', 'sm_is_purchase_attributable_by', 'unique_dimension_value_count', 'days_to_conversion'];
const MTA_MODEL = {table: 'obt_orders', date: 'order_processed_at_local_datetime', dateAlias: 'selected_calendar.date',
  requires: {obt_orders: MTA_ORDERS, [MTA_JOURNEYS]: MTA_FIELDS}};
export const questions = [
  ...liveQuestions,
  {key: 'kpis', dateAlias: 'selected_calendar.date', name: 'Net revenue', table: SUMMARY, date: 'date', display: 'scalar', settings: neutralScalar('net_revenue'),
    description: 'Selected dates against Compare with and Second comparison. Summary orders can include later Shopify cancellations. Refunds post on refund date. Orders and Products default to valid orders by processed date.',
    metrics: {...summaryMetrics, sessions: 'website_sessions_summary'},
    variants: [
      {key: 'kpi_orders', name: 'Orders', display: 'smartscalar', settings: scalar('summary_orders')},
      {key: 'kpi_spend', name: 'Ad spend', display: 'scalar', settings: neutralScalar('ad_spend')},
      {key: 'kpi_mer', name: 'MER', display: 'smartscalar', settings: scalar('mer')},
      {key: 'kpi_order_value', name: 'Revenue per order', display: 'smartscalar', settings: scalar('net_revenue_per_summary_order')},
      {key: 'kpi_sessions', name: 'Website sessions', display: 'smartscalar', settings: scalar('sessions')}]},
  {key: 'comparison', dateAlias: 'selected_calendar.date', name: 'Revenue drivers vs each baseline', columns:{...headings({volume_effect:'Volume',value_effect:'Order value',period_net_revenue:'Revenue',net_revenue_difference:'Change',net_revenue_change:'% change'}), period:{column_title:'Period',text_wrapping:true}}, table: SUMMARY, date: 'date', settings: {...changeColors('net_revenue_change','net_revenue_difference'),
      ...showing(['period', 'period_net_revenue', 'net_revenue_difference', 'net_revenue_change', 'volume_effect', 'value_effect',
        'start_date', 'end_date', 'period_summary_orders', 'summary_orders_change', 'period_ad_spend', 'ad_spend_change', 'period_mer', 'mer_change']),
      'table.column_widths':[120,112,110,106,99,115,140,140]},
    description: 'Changes require the same stores in both periods. Percentage changes require a positive baseline for that measure. Order volume holds earlier revenue per order constant. The balance reflects revenue per order. Previous period follows the selection: one day compares with the same weekday a week earlier, a calendar month, quarter or year with the one before, other ranges with the days just before. Periods use the selected dates; one still in progress runs through the latest day with summary rows for the selected stores, so a month in progress compares with the previous month to date; Change is the selected period divided by the comparison period, minus one.',
    metrics: pick(summaryMetrics, 'net_revenue', 'summary_orders', 'ad_spend', 'mer')},
  {key: 'comparison_measures', dateAlias: 'selected_calendar.date', name: 'Selected period vs. baselines', table: SUMMARY, date: 'date',
    description: 'Each measure shows its selected value followed by each baseline. Change is relative to that row and requires matching store coverage and a positive baseline. Start and end dates are available in the question.',
    settings: {...showing(['measure_period', 'display_value', 'value_change', 'start_date', 'end_date'], ['measure_period', 'display_value', 'value_change']),
      'table.column_widths': [128, 86, 72], 'table.pagination': false},
    columns: {measure_period: {column_title: 'Measure / period', text_wrapping: true}, display_value: {column_title: 'Value'}, value_change: {column_title: 'Change'}},
    metrics: pick(summaryMetrics, 'net_revenue', 'summary_orders', 'ad_spend', 'mer')},
  {key: 'trend', dateAlias: 'selected_calendar.date', name: 'Net revenue by day', table: SUMMARY, date: 'date', display: 'line', settings: trendLine('net_revenue', 'Net revenue'),
    description: 'Daily or cumulative values (Trend values), with Compare with dashed, day for day. Cumulative values sum each day from the period start, so ratios stay ratios of sums, and Compare with ends on its whole-period total, as the summary compares. Missing days are gaps.',
    metrics: {...summaryMetrics, sessions: 'website_sessions_summary'},
    variants: [
      {key: 'trend_orders', name: 'Orders by day', display: 'line', settings: trendLine('summary_orders', 'Orders')},
      {key: 'trend_order_value', name: 'Revenue per order by day', display: 'line', settings: trendLine('net_revenue_per_summary_order', 'Revenue / order')},
      {key: 'trend_spend', name: 'Ad spend by day', display: 'line', settings: trendLine('ad_spend', 'Ad spend')},
      {key: 'trend_mer', name: 'Marketing efficiency by day', display: 'line', settings: trendLine('mer', 'MER')},
      {key: 'trend_sessions', name: 'Website sessions by day', display: 'line', settings: trendLine('sessions', 'Sessions')}]},
  {key: 'revenue_changes', dateAlias: 'selected_calendar.date', name: 'Biggest changes', table: SUMMARY, date: 'date',
    settings: {...changeColors('net_revenue_difference', 'net_revenue_change'),
      ...showing(['date', 'net_revenue_difference', 'net_revenue_change', 'comparison_date', 'net_revenue', 'compare_net_revenue']),
      'table.column_widths': [135, 106, 102, 149]},
    columns: headings({net_revenue_difference: 'Change', net_revenue_change: '% change'}),
    description: 'The three selected dates whose net revenue moved most against the same day of Compare with. A published day with no sales in the selected channel counts as zero.',
    metrics: pick(summaryMetrics, 'net_revenue')},
  {key: 'contributions', dateAlias: 'selected_calendar.date', name: 'Sales channel contributions', table: SUMMARY, date: 'date', settings: {...showing(['channel','net_revenue_difference','period_net_revenue','compare_net_revenue']), ...changeColors('net_revenue_difference')},
    description: 'Net revenue by valid sales channel against Compare with, largest absolute change first. Blank changes mean comparison is off or a store has no rows in one period.',
    metrics: pick(summaryMetrics, 'net_revenue')},
  {key: 'deductions', dateAlias: 'selected_calendar.date', name: 'Revenue and deductions', table: SUMMARY, date: 'date',
    settings: {'table.column_widths': [112, 101, 134, 103]},
    columns: {measure: {column_title: 'Measure', text_wrapping: true}, ...headings({amount:'Amount', compare_amount:'Compare with'})},
    description: 'Published signs, against Compare with; the unreconciled difference makes remaining adjustments visible without attributing a cause.'},
  {key: 'purchase_mix', dateAlias: 'selected_calendar.date', name: 'New versus repeat purchases', table: SUMMARY, date: 'date',
    settings: {...changeColors('net_revenue_difference'),
      ...showing(['purchase_type', 'net_revenue', 'net_revenue_difference', 'compare_net_revenue', 'summary_orders', 'net_revenue_per_order']),
      'table.column_widths': [114, 115, 111, 134, 92, 140]},
    columns: {...headings({net_revenue:'Revenue', net_revenue_difference:'Change', compare_net_revenue:'Compare with'}),
      purchase_type: {column_title: 'Purchase', text_wrapping: true}},
    description: 'Published order measures, not unique buyers, against Compare with. Adjustments can affect revenue and counts independently, so the unclassified balance has no per-order average.'},
  {key: 'business', dateAlias: 'selected_calendar.date', name: 'Business summary', table: SUMMARY, date: 'date', settings: showing(BUSINESS,
    ['period', 'net_revenue', 'summary_orders', 'net_revenue_per_summary_order', 'ad_spend', 'mer', 'sessions']),
    description: 'Revenue changes compare adjacent complete periods in the selection. Percentages require positive prior revenue. New and repeat revenue count refunds on the order\'s day, so the repeat share is of their sum, not of net revenue. Summary measures by Day, Week (Monday start) or Month (Period), with the selected period total first, followed by periods newest first. Edge periods the dates only partly cover are marked partial.',
    metrics: {...summaryMetrics, sessions: 'website_sessions_summary'},
    variants: [
      {key: 'business_revenue', name: 'Sales vs prior complete interval', display: 'table', settings: {...showing(BUSINESS,
        ['period', 'net_revenue', 'net_revenue_difference', 'net_revenue_change', 'summary_orders', 'net_revenue_per_summary_order',
          'sessions', 'gross_revenue', 'discounts', 'demand_before_returns', 'refunds']), 'table.column_widths': [110, 112, 102]},
        columns: {period: {column_title: 'Period', text_wrapping: true}, ...headings({net_revenue_difference:'Change', net_revenue_change:'Change %'})}},
      {key: 'business_efficiency', name: 'Marketing efficiency · sales channel', display: 'table', settings: showing(BUSINESS, ['period', 'ad_spend', 'mer', 'spend_per_order', 'spend_per_session', 'spend_share_of_revenue'])},
      {key: 'business_purchases', name: 'New and repeat purchases · sales channel', display: 'table', settings: showing(BUSINESS, ['period', 'new_revenue',
        'new_orders', 'new_revenue_per_order', 'repeat_revenue', 'repeat_orders', 'repeat_revenue_per_order', 'repeat_share_of_revenue'])}]},
  {key: 'store_context', name: 'Reporting context', table: 'dim_stores',
    requires: {dim_stores: ['sm_store_id', 'store_name', 'store_currency_code', 'store_timezone'], [SUMMARY]: ['sm_store_id', 'date']},
    description: 'Each store\'s reporting currency and time zone, and its latest date with summary rows. Dates are calendar dates in the store\'s time zone; the latest day may be incomplete.'},
  {key: 'stores', dateAlias: 'selected_calendar.date', name: 'Stores · revenue vs first comparison', table: SUMMARY, date: 'date', several: true, settings: {...changeColors('net_revenue_change'),
      ...showing(['store_name', 'net_revenue_change', 'net_revenue', 'store_currency', 'latest_date', 'summary_orders', 'ad_spend', 'mer',
        'net_revenue_per_summary_order', 'brand_name', 'logo_url', 'store_id']), 'table.column_widths': [112, 100, 110]},
    requires: STORE_ROSTER,
    columns: {logo_url: image, store_name: {column_title: 'Store', text_wrapping: true}, ...headings({net_revenue_change: 'Change', net_revenue: 'Revenue'})},
    description: 'Missing activity first, then revenue declines within reporting currency. Latest record shows activity only. Revenue change is against Compare with. Select a store to open its executive summary.',
    metrics: summaryMetrics},
  {key: 'platform_periods', dateAlias: 'selected_calendar.date', name: 'Ad delivery by period · ad platform only', table: ADS, date: 'date',
    settings: {'table.column_widths': [116, 132, 102]}, columns: {period: {column_title: 'Period', text_wrapping: true}},
    description: 'Platform-reported delivery and results by Day, Week or Month, for the selected Ad platform or all of them combined. CPM is spend per thousand impressions; conversion rate is conversions per click.',
    metrics: pick(paidMetrics, 'impressions', 'clicks', 'click_through_rate', 'ad_spend', 'platform_conversions', 'platform_revenue',
      'platform_roas', 'cost_per_platform_conversion')},
  {key: 'paid_channel', name: 'Ad platform economics', table: ADS, date: 'date',
    description: 'Per advertising platform across all sales channels. Platform attribution can overlap; ROAS is not MER or incrementality. Check currency and volume.',
    metrics: paidMetrics},
  {key: 'paid_trend', dateAlias: 'selected_calendar.date', name: 'Ad platform trend', table: ADS, date: 'date', display: 'line',
    settings: {'graph.dimensions': ['period', 'ad_platform'], 'graph.show_legend': true, 'graph.metrics': ['value'], 'graph.x_axis.title_text': 'Period',
      'graph.y_axis.title_text': 'Trend measure'},
    description: 'The Trend measure by Day, Week or Month for the seven ad platforms with the most impressions, the rest as Other. Ratios are recomputed from each line\'s sums. A week or month the dates only partly cover holds only those days; a period in progress ends yesterday.',
    metrics: pick(paidMetrics, 'ad_spend', 'impressions', 'clicks', 'platform_conversions', 'platform_revenue')},
  {key: 'paid_breakdown', dateAlias: 'selected_calendar.date', name: 'Spend breakdown', table: ADS, date: 'date',
    description: 'The ten largest by spend, broken down by ad platform, campaign, campaign type or tactic, against Compare with. Shares are of all spend in the selection.',
    metrics: pick(paidMetrics, 'ad_spend'),
    variants: [{key: 'paid_breakdown_chart', name: 'Spend by breakdown', display: 'row',
      settings: {'graph.dimensions': ['name'], 'graph.metrics': ['ad_spend'], 'graph.x_axis.title_text': 'Break down spend by',
        'graph.y_axis.title_text': 'Ad spend'}}]},
  {key: 'paid_movement', dateAlias: 'selected_calendar.date', name: 'Spend by campaign movement', table: ADS, date: 'date', display: 'row',
    columns: headings({review: 'Review', campaign_count: 'Campaigns', movement_spend: 'Current spend'}),
    settings: {'graph.dimensions': ['review'], 'graph.metrics': ['movement_spend'], 'graph.x_axis.title_text': 'Change vs first comparison',
      'graph.y_axis.title_text': 'Current spend', 'graph.show_values': true},
    description: 'All current campaigns with an ID before the ranking limit. Return is platform ROAS. No comparison includes unmatched campaigns, nonpositive spend or missing ROAS in either period. Campaigns are matched by platform, account and campaign ID.',
    metrics: campaignMetrics},
  {key: 'paid_campaign', dateAlias:'selected_calendar.date', name: 'Higher spend, lower ROAS first', table: ADS, date: 'date',
    settings: {...showing(CAMPAIGN_COLUMNS, CAMPAIGN_COLUMNS.slice(0, -1)), ...changeColors('roas_difference'), 'table.column_widths': [154, 102, 96]},
    columns: {campaign_name: {column_title: 'Campaign', text_wrapping: true}, ...headings({ad_spend_difference: 'Δ spend', roas_difference: 'Δ ROAS', review: 'Review'})},
    description: 'Up to 200 campaigns. Higher spend and lower platform ROAS against Compare with appear first. ROAS change is in multiples. Campaign identity includes platform, account and campaign ID; spend without a campaign ID is left out here and counted in Ad platform economics. Platform-reported attribution and conversions. Select a campaign name to filter by it.',
    metrics: campaignMetrics},
  {key:'creative_coverage', name:'Spend linked to a creative ID · all formats', table: ADS, date:'date',
    requires:{[ADS]:['ad_creative_id']}, metrics:pick(paidMetrics,'ad_spend'), columns:headings({linked_share:'Linked share',unlinked_spend:'Without creative ID',ad_spend:'All spend'}),
    description:'All formats before creative filters or minimums. Spend with a creative ID divided by all delivery spend, by platform.'},
  {key: 'creative_totals', dateAlias: 'selected_calendar.date', name: 'Creative spend', table: ADS, date: 'date', display: 'scalar', settings: neutralScalar('ad_spend'),
    requires: {[ADS]: ['ad_creative_id', 'ad_creative_format']},
    description: 'Spend on ads with a creative ID; Paid marketing counts all spend. A creative is new when its first day with spend, looking back a year, falls in the selection. Platform ROAS is against Compare with and Second comparison.',
    metrics: pick(paidMetrics, 'ad_spend', 'platform_roas'),
    variants: [
      {key: 'creative_roas', name: 'Creative platform ROAS', display: 'smartscalar', settings: scalar('platform_roas')},
      {key: 'creative_count', name: 'Creatives with spend', display: 'scalar', settings: neutralScalar('creatives')},
      {key: 'creative_new', name: 'New creatives', display: 'scalar', settings: neutralScalar('new_creatives')}]},
  {key: 'creative_formats', dateAlias: 'selected_calendar.date', name: 'Creative formats', table: ADS, date: 'date',
    settings: {...showing(['creative_format', 'ad_spend', 'platform_roas', 'platform_roas_change', 'share_of_spend', 'creatives',
      'ad_spend_change', 'click_through_rate', 'compare_ad_spend', 'compare_platform_roas']), ...changeColors('platform_roas_change'),
      'table.column_widths': [85, 95, 80, 88]},
    columns: headings({platform_roas: 'ROAS', platform_roas_change: 'Δ ROAS'}),
    requires: {[ADS]: ['ad_creative_id', 'ad_creative_format']},
    description: 'Creative spend and platform results by each creative\'s latest format against Compare with. Shares are of creative spend in the selection. Select a format to filter the tab by it.',
    metrics: pick(paidMetrics, 'ad_spend', 'click_through_rate', 'platform_roas')},
  {key: 'creative_launches', dateAlias: 'selected_calendar.date', name: 'Creative launches', table: ADS, date: 'date',
    requires: {[ADS]: ['ad_creative_id', 'ad_creative_format']},
    description: 'Creatives that started spending in the selection, by the week (Monday start) of their first spend, beside those already running. Shares are of creative spend in the selection.',
    metrics: pick(paidMetrics, 'ad_spend', 'click_through_rate', 'platform_roas')},
  {key: 'creative_assets', name: 'Current creative assets', table: ASSETS,
    requires: {[ASSETS]: ['sm_store_id', 'source_system', 'ad_creative_id', 'ad_campaign_id', 'ad_id', 'asset_role', 'asset_text',
      'asset_image_url', 'asset_video_url', 'asset_video_id', 'asset_id', 'asset_link_url', 'asset_pinned_position', 'asset_performance_label', 'asset_status', 'sm_ad_creative_asset_key']},
    columns: {image_url: image, video_url: {...link, link_text: 'Open video'}, destination_url: link, ads: {column_title: 'Ads'},
      asset_pinned_position: {column_title: 'Pinned position'}, asset_performance_label: {column_title: 'Platform rating'},
      asset_status: {column_title: 'Platform status'}},
    description: 'One row per published asset, the first 500 by store, ad platform and creative. Ads counts the creative\'s ads that carry it (blank for assets in no ad), and the platform columns list every value those ads report. Select a creative in the ranking or filter by asset type. Includes assets without spend and videos whose platform supplies only an ID. Inventory reflects current state across all dates. Ad platform and Campaign ID narrow it; campaign, ad set and ad names do not, since assets carry only IDs.'},
  {key: 'creatives', dateAlias: 'selected_calendar.date', name: 'Creatives', table: ADS, date: 'date', settings: {
      ...changeColors('platform_roas_change'), 'table.column_widths': [151, 103, 96],
      ...showing(['creative_title', 'ad_spend', 'platform_roas', 'ad_spend_change', 'platform_roas_change', 'platform_conversions', 'image_url',
        'ad_platform', 'creative_format', 'first_spend', 'compare_ad_spend', 'compare_platform_roas', 'impressions', 'clicks',
        'click_through_rate', 'cost_per_platform_conversion', 'platform_revenue', 'creative_body', 'call_to_action', 'ad_url', 'creative_key', 'creative_id'])},
    requires: {[ADS]: ['ad_creative_id', 'ad_creative_title', 'ad_creative_name', 'ad_creative_body', 'ad_creative_call_to_action_type',
      'ad_creative_image_url', 'ad_creative_thumbnail_url', 'ad_creative_format', 'ad_creative_post_url', 'ad_creative_facebook_url',
      'ad_creative_instagram_url']},
    columns: {image_url: image, ad_url: link, creative_title: {column_title: "Creative", text_wrapping: true}, ...headings({platform_roas: "ROAS", ad_spend: "Spend"})},
    description: 'The top 48 creatives by the chosen sort, at or above the minimum spend and conversions, with spend and ROAS against Compare with. First spend looks back a year and is blank for a creative already spending then. Platform-reported conversions and revenue; image links can expire.',
    metrics: paidMetrics},
  {key: 'product_totals', dateAlias: 'selected_calendar.date', name: 'Product net revenue', table: ORDER_LINES, date: PROCESSED, display: 'smartscalar', settings: scalar('net_revenue'),
    description: 'All products for the selection on the order-processed date, valid orders, against Compare with and Second comparison.',
    variants: [{key: 'product_units', name: 'Product net units', display: 'smartscalar', settings: scalar('units')}]},
  {key: 'product', dateAlias: 'selected_calendar.date', name: 'Products ranked', table: ORDER_LINES, date: PROCESSED,
    requires: {[ORDER_LINES]: PRODUCT_COLUMNS},
    ...productTable,
    description: 'The ten products or variants (Group by) with the largest Rank by value, or the biggest gainers or decliners with a value in both periods. Select a single-period ranking for unmatched products. Valid orders by processed date, not refund-event date; refunds are signed positive here. Check missing and zero-cost lines before relying on gross profit. Unconfigured costs can overstate profit.'},
  {key: 'product_explorer', dateAlias: 'selected_calendar.date', name: 'Products: first 200', table: ORDER_LINES, date: PROCESSED,
    requires: {[ORDER_LINES]: PRODUCT_COLUMNS},
    ...productTable,
    description: 'Every product or variant (Group by) by Rank by value, largest first, up to the first 200. Find a product keeps those whose product or variant title contains the text, or whose product ID, variant ID or a SKU sold is exactly it, before the 200 are counted. Share of total stays against all products, so shares add up to the total: a product with a negative value has a negative share, and there are no shares when the total is not above zero. Valid orders by processed date. Check missing and zero-cost lines before relying on gross profit.'},
  {key: 'retention_channels', name: 'Acquisition channels in this window', table: COHORTS,
    columns: headings({acquisition_channel: 'Acquisition channel', coverage: 'Status'}),
    description: 'Channels with first-month customers at any selected store before segment filters. With no channel selected, Online DTC is preferred when available.'},
  {key: 'retention_month_one', name: 'Retention at the same age', table: COHORTS,
    settings: {...changeColors('point_change'), 'table.pagination': true, 'table.column_widths': [150, 94, 109, 84, 114, 110, 112, 105],
      ...showing(['cohort', 'retention_rate', 'point_change', 'month_age', 'lifetime_revenue_per_customer', 'gross_profit_lifetime_value', 'cohort_size', 'active_customers'])},
    columns: {cohort: {column_title: 'Cohort', text_wrapping: true}, ...headings({point_change:'vs prior (pp)', retention_rate:'Returned', month_age:'Age (mo)',
      lifetime_revenue_per_customer:'Rev / buyer', gross_profit_lifetime_value:'GP / buyer', active_customers:'Returning'})},
    description:'Return rate vs the preceding acquisition month in the same store and channel, in percentage points. Revenue and gross profit per original customer are cumulative through the selected month of age. Missing costs can overstate profit.'},
  {key: 'retention', name: 'Cohort curves', table: COHORTS,
    description: 'Six cohorts (Chart cohorts) through the As-of month (at most the latest completed month), by age. Rate measure is monthly retention or the share who purchased a second time; Value measure is gross profit or revenue per cohort customer. Compare equal elapsed ages.',
    variants: [
      {key: 'retention_curve', name: 'Cohort rate by age', display: 'line', settings: {'graph.dimensions': ['month_age', 'cohort'], 'graph.show_legend': true,
        'graph.metrics': ['cohort_rate'], 'graph.x_axis.title_text': 'Months since first order', 'graph.y_axis.title_text': 'Rate measure'}},
      {key: 'retention_value_curve', name: 'Cohort value by age', display: 'line', settings: {'graph.dimensions': ['month_age', 'cohort'], 'graph.show_legend': true,
        'graph.metrics': ['cohort_value'], 'graph.x_axis.title_text': 'Months since first order', 'graph.y_axis.title_text': 'Value measure'}}]},
  {key: 'retention_matrix', name: 'Cohort rates · shading by age', table: COHORTS, settings: {'table.column_widths': [116, 112, 98], ...showing(MATRIX, MATRIX.filter(c => !c.startsWith('value_'))), ...heat('rate')},
    columns: headings({last_elapsed_month: 'Last elapsed age'}),
    description: 'The Rate measure for twelve cohorts by month of age. A blank through the last elapsed month means no published rate. Later ages have yet to elapse.',
    variants: [{key: 'retention_value_matrix', name: 'Cohort values · shading by age', display: 'table',
      settings: {'table.column_widths': [116, 112, 98], ...showing(MATRIX, MATRIX.filter(c => !c.startsWith('rate_'))), ...heat('value')}}]},
  {key: 'retention_segments', name: 'Segments by acquisition attribute', table: COHORTS,
    description: 'Select an acquisition attribute to see segments by first-month customers. Select one to show its cohorts.'},
  {key: 'geography_totals', dateAlias: 'selected_calendar.date', name: 'Valid-order net revenue', table: ORDERS, date: PROCESSED, display: 'smartscalar', settings: scalar('net_revenue'),
    requires: SHIPPING,
    description: 'Valid orders with a processed date. Coverage counts two-letter country codes, or state codes when filtering to US. Unknown codes like ZZ can pass this check even if the map cannot place them.',
    variants: [
      {key: 'geography_orders_total', name: 'Valid orders', display: 'smartscalar', settings: scalar('orders')},
      {key: 'geography_coverage', name: 'Two-letter code coverage', display: 'smartscalar', columns: headings({mapped_coverage: 'Two-letter code coverage'}), settings: scalar('mapped_coverage')}]},
  {key: 'geography', dateAlias: 'selected_calendar.date', name: 'Countries by revenue movement', table: ORDERS, date: PROCESSED, settings: {...changeColors('net_revenue_change'),
      ...showing(['country', 'net_revenue_difference','net_revenue', 'net_revenue_change', 'orders', 'net_revenue_per_order', 'share_of_net_revenue', 'compare_net_revenue', 'map_orders'],
        ['country', 'net_revenue_difference','net_revenue', 'net_revenue_change', 'orders', 'net_revenue_per_order', 'share_of_net_revenue', 'compare_net_revenue'])},
    requires: SHIPPING,
    description: 'Valid orders by shipping country and processed date, with revenue change against Compare with; a country that sold only in Compare with shows its decline. Net revenue here counts refunds against the order, so it can differ from the summary, which counts them on the refund\'s day. Select a country to see its regions. Select one store: currencies can differ between stores.',
    variants: [{key: 'geography_map', name: 'Valid orders by country', display: 'map',
      settings: {'map.type': 'region', 'map.region': 'world_countries', 'map.dimension': 'country', 'map.metric': 'map_orders'}}]},
  {key: 'geography_regions', dateAlias: 'selected_calendar.date', name: 'Regions by revenue movement', table: ORDERS, date: PROCESSED,
    columns: headings({net_revenue_difference: 'Change', net_revenue_change: '% change', net_revenue: 'Revenue'}),
    settings: {...changeColors('net_revenue_change'), 'table.column_widths': [84, 82, 103, 105, 104],
      ...showing(['country', 'region', 'net_revenue_difference','net_revenue', 'net_revenue_change', 'orders', 'net_revenue_per_order', 'compare_net_revenue'])},
    requires: SHIPPING,
    description: 'Valid orders by shipping region in the selected country (every country when none is selected); a region that sold only in Compare with shows its decline. US states, territories and military destinations use postal codes. Destinations without a map shape remain in this table. Select a region to scope the totals and orders.'},
  {key: 'geography_states', name: 'Valid orders by US state', table: ORDERS, date: PROCESSED, display: 'map',
    settings: {'map.type': 'region', 'map.region': 'us_states', 'map.dimension': 'region', 'map.metric': 'orders'},
    requires: SHIPPING,
    description: 'Valid US orders by state, shaded by orders. Other countries\' regions are in the regions table.'},
  {key: 'geography_trend', name: 'Destination revenue by day', table: ORDERS, date: PROCESSED, display: 'line',
    settings: {'graph.dimensions': ['date'], 'graph.metrics': ['net_revenue'], 'graph.x_axis.title_text': 'Date', 'graph.y_axis.title_text': 'Net revenue'},
    variants: [{key:'geography_order_trend', name:'Destination orders by day',display:'line',
      settings:{'graph.dimensions':['date'],'graph.metrics':['orders'],'graph.x_axis.title_text':'Date','graph.y_axis.title_text':'Orders'}}],
    requires: SHIPPING,
    description: 'Valid-order net revenue and valid orders by processed date for the shipping scope.'},
  {key: 'orders', name: 'Orders, newest first', table: ORDERS, date: PROCESSED, settings: showing(ORDER_COLUMNS, ORDER_COLUMNS.slice(0, -1)),
    requires: {[ORDERS]: ['order_name', 'order_number', 'order_id', 'sm_order_type', 'order_payment_status', 'is_order_sm_valid',
      'sm_utm_source_medium', 'order_shipping_country_code', 'order_shipping_state']},
    description: 'The 500 most recently processed orders in the selection, valid ones unless Order population is All orders, in the shipping scope. Find an order by name, number or ID. Select an order name to see its details and attribution evidence.'},
  {key: 'order_detail', name: 'Select an order to see detail', table: ORDERS, date: PROCESSED, display: 'object',
    requires: {[ORDERS]: ['order_name', 'order_created_at_local_datetime', 'sm_order_sales_channel', 'order_index', 'order_refund_quantity',
      'order_product_titles_csv', 'order_net_shipping', 'order_total_taxes', 'order_total_revenue', 'order_discount_codes_csv',
      'order_shipping_country', 'order_cancelled_at_local_datetime', 'order_cancellation_reason']},
    description: 'The order selected in the orders table, within the selected dates.'},
  {key: 'order_attribution', name: 'Select an order for attribution evidence', table: 'fct_order_attribution_signals', date: PROCESSED,
    dateAlias: 'selected_calendar.date',
    requires: {fct_order_attribution_signals: [...ORDER_EVIDENCE_FIELDS, 'order_processed_at']},
    description: 'After selection, an empty result means no evidence for that order in scope. Priority 1 marks primary signals. Groups describe the evidence; they never assign or recompute credit.'},
  {key: 'fulfillment', name: 'Orders awaiting fulfillment', table: 'rpt_shopify_order_fulfillment',
    requires: FULFILLMENT_QUEUE_SOURCE,
    settings: showing(['order_name', 'age_hours', 'fulfillment_status', 'remaining_units', 'products', 'store_id', 'shopify_admin_url']),
    columns: {...headings({fulfillment_status: 'Fulfillment status', remaining_units: 'Units remaining', age_hours: 'Hours waiting', products: 'Products'}),
      shopify_admin_url: {...link, link_text: 'Open in Shopify', column_title: 'Shopify admin'}},
    description: 'The 100 oldest outstanding Shopify orders in the selected stores, as of the Shopify updates shown beside them. Partial orders are included. A blank quantity means Shopify has not reported the remaining units. Find an open order, Fulfillment status and Waiting search every outstanding order, not only these 100.'},
  {key:'fulfillment_summary', name:'All outstanding Shopify orders', table:'rpt_shopify_order_fulfillment', requires:FULFILLMENT_SOURCE,
    settings: {'table.column_widths': [111, 108, 106]},
    columns:headings({oldest_hours:'Oldest (h)',known_units:'Units left',partial_orders:'Partial'}),
    description:'All open orders before queue filters. Units sum known quantities only.'},
  {key:'support_summary', name:'All open tickets',table:'obt_customer_support_tickets',requires:SUPPORT_QUEUE_SOURCE,
    columns:headings({oldest_hours:'Oldest wait (h)',unassigned_tickets:'No assigned team'}),
    description:'All open tickets excluding spam, before queue filters.'},
  {key: 'fulfillment_age', name: 'Orders awaiting fulfillment by age', table: 'rpt_shopify_order_fulfillment', requires: FULFILLMENT_SOURCE, hideWhenEmpty: true,
    display: 'row', settings: queueAgeChart('Orders', 'Time waiting'),
    description: 'Age of all outstanding Shopify orders, including orders beyond the worklist.', variants:[{key:'fulfillment_age_total',name:'Currently open orders',display:'scalar',settings:neutralScalar('backlog_total')}]},
  {key: 'shopify_updates', name: 'Shopify updates through (UTC)', table: 'rpt_shopify_order_fulfillment', hideWhenEmpty: true,
    requires: {rpt_shopify_order_fulfillment: ['sm_store_id', 'orders_synced_at']}, display: 'scalar', settings: neutralScalar('updates_through'),
    description: 'The latest synced Shopify order change that the current open orders, age bands and worklist include. With several stores, the earliest of their latest changes.'},
  {key: 'service_age', name: 'Open tickets by age', table: 'obt_customer_support_tickets', requires: CUSTOMER_SERVICE_SOURCE, hideWhenEmpty: true,
    display: 'row', settings: queueAgeChart('Tickets', 'Time open'),
    description: 'Age of the full open ticket backlog. Spam is excluded.', variants:[{key:'service_age_total',name:'Currently open tickets',display:'scalar',settings:neutralScalar('backlog_total')}]},
  {key: 'subscription_movement', dateAlias: 'selected_calendar.date', name: 'Subscription starts in period', table: 'rpt_subscriptions_performance_daily', date: 'date',
    requires: SUBSCRIPTIONS_SOURCE,
    description: 'The opening balance uses the previous day’s close for every store in the selected period. A missing close leaves it blank. Skio pauses, failed payments and recoveries can change active counts without a start or cancellation. The current period ends on the latest published day. Comparisons require complete daily records for both periods.',
    display: 'smartscalar', settings: previousPeriod('period_starts'),
    variants: [{key: 'period_cancellations', name: 'Active cancellations in period', display: 'smartscalar', settings: previousPeriod('period_cancellations', true)},
      {key: 'period_passive', name: 'Passive endings in period', display: 'smartscalar', settings: previousPeriod('period_passive', true)},
      {key: 'opening_active', name: 'Opening active subscriptions', display: 'scalar', settings: neutralScalar('opening_active')},
      {key: 'closing_active', name: 'Closing active subscriptions', display: 'smartscalar',
        settings: {'scalar.field': 'closing_active', 'scalar.comparisons': [{id: 'opening', type: 'anotherColumn', column: 'opening_active', label: 'opening balance'}]}}]},
  {key: 'subscription_period_comparison', dateAlias: 'selected_calendar.date', name: 'Starts, endings and other balance changes',
    table: 'rpt_subscriptions_performance_daily', date: 'date', requires: SUBSCRIPTIONS_SOURCE,
    description: 'Other changes reconcile the prior calendar close to the closing balance, including pauses and returns. Subscription counts across the selected dates and the preceding range of equal length; a period still in progress runs through the latest day with rows. Prior counts require daily observations. A change from zero has no percentage. Selected dates name any selected days a store has no rows for, which leave the totals incomplete.',
    columns: {...headings({selected_count: 'Selected', prior_count: 'Prior', change_rate: 'Change', selected_dates: 'Selected dates', prior_dates: 'Previous dates'}),
      measure: {column_title: 'Flow', text_wrapping: true}},
    settings: {...showing(['measure', 'selected_count', 'prior_count', 'change_rate', 'selected_dates', 'prior_dates']), 'table.column_widths': [97, 97, 81, 85, 220, 220]}},
  {key: 'subscriptions', name: 'Active subscriptions by day', table: 'rpt_subscriptions_performance_daily', date: 'date',
    requires: SUBSCRIPTIONS_SOURCE,
    description: 'Daily subscription balances and flows in the selected period.',
    display: 'line', settings: {'graph.dimensions': ['date'], 'graph.metrics': ['subscriptions_active'], 'graph.x_axis.title_text': 'Date', 'graph.y_axis.title_text': 'Subscriptions', series_settings: {subscriptions_active: {title: 'Active subscriptions'}}},
    variants: [{key: 'subscription_flows', name: 'Subscription starts and endings', display: 'line',
      settings: {'graph.dimensions': ['date'], 'graph.metrics': ['subscriptions_new', 'subscriptions_cancelled','subscriptions_cancelled_passive'],
        'graph.x_axis.title_text': 'Date', 'graph.y_axis.title_text': 'Subscriptions', 'graph.y_axis.auto_split': false,
        series_settings: {subscriptions_new: {title: 'Starts', color: UP}, subscriptions_cancelled: {title: 'Active cancellations', color: DOWN}, subscriptions_cancelled_passive:{title:'Passive endings', color:'#A989C5'}}}}]},
  {key: 'inventory', name: 'Lowest stock by item and location', table: 'obt_inventory_positions',
    requires: INVENTORY_QUEUE_SOURCE, hideWhenEmpty: true,
    settings: {...showing(['product_title', 'inventory_location_name', 'inventory_quantity_available', 'inventory_quantity_on_hand',
      'inventory_quantity_committed', 'inventory_quantity_incoming', 'sku', 'snapshot_utc']),
    'table.column_widths': [115, 130, 92, 90, 90, 90, 120, 150]},
    columns: {...headings({sku: 'SKU', inventory_quantity_available: 'Available', inventory_quantity_on_hand: 'On hand',
      inventory_quantity_committed: 'Committed', inventory_quantity_incoming: 'Incoming', snapshot_utc: 'Snapshot (UTC)'}),
      product_title: {column_title: 'Product', text_wrapping: true}, inventory_location_name: {column_title: 'Location', text_wrapping: true}},
    description: 'Lowest available stock by item and location. Up to 100 rows. Find stock and Location search every eligible position. Select a SKU to see it at every location, or a location to keep only its stock.'},
  {key: 'inventory_locations', name: 'Available stock by location', table: 'obt_inventory_positions',
    requires: {obt_inventory_positions: [...inventoryFields, 'inventory_location_name']}, hideWhenEmpty: true,
    description: 'The ten locations with the most eligible available units.', display: 'row',
    settings: {'graph.dimensions': ['location'], 'graph.metrics': ['available_units'], 'graph.x_axis.title_text': 'Location',
      'graph.y_axis.title_text': 'Available units', 'graph.show_values': true, series_settings: {available_units: {title: 'Available units'}}}},
  {key: 'inventory_totals', name: 'Available units', table: 'obt_inventory_positions',
    requires: {obt_inventory_positions: [...inventoryFields, 'inventory_snapshot_at']}, hideWhenEmpty: true,
    description: 'One position counts one inventory record at a source and location. A product can have several positions.',
    display: 'scalar', settings: neutralScalar('available_units'),
    variants: [{key: 'stockouts', name: 'Out-of-stock positions', display: 'scalar', settings: neutralScalar('out_of_stock_positions')},
      {key: 'stock_positions', name: 'Eligible positions', display: 'scalar', settings: neutralScalar('eligible_positions')},
      {key: 'stock_observed', name: 'Stock observations and the 28-day sales window', display: 'table',
        settings: showing(['oldest_stock_day', 'latest_stock_day', 'older_positions', 'undated_positions', 'available_units', 'out_of_stock_positions', 'eligible_positions'],
          ['oldest_stock_day', 'latest_stock_day', 'older_positions', 'undated_positions']),
        columns: headings({oldest_stock_day:'Oldest', latest_stock_day:'Latest', older_positions:'Before window', undated_positions:'Undated'})}]},

  {key: 'customer_service', name: 'Current open tickets, oldest first', table: 'obt_customer_support_tickets',
    requires: SUPPORT_QUEUE_SOURCE,
    settings: showing(['ticket_id', 'subject', 'age_hours', 'priority', 'team', 'channel', 'assignee', 'ticket_status', 'help_desk_url'],
      ['ticket_id', 'subject', 'age_hours', 'priority', 'team', 'channel', 'assignee', 'help_desk_url']),
    columns: {...headings({ticket_id: 'Ticket', ticket_status: 'Status', age_hours: 'Hours open', priority: 'Priority', team: 'Team',
      channel: 'Channel', assignee: 'Assignee'}), subject: {column_title: 'Subject', text_wrapping: true},
      help_desk_url: {...link, link_text: 'Open ticket', column_title: 'Help desk'}},
    description: 'Current open tickets, oldest first. Spam is excluded. Up to 100 rows. Find a ticket, Priority, Team and Ticket channel search every open ticket. Select a priority, team or channel to keep only its tickets.'},
  {key: 'attribution', dateAlias: 'selected_calendar.date', name: 'Orders by channel or attribution status', table: 'obt_orders', date: 'order_processed_at_local_datetime', requires: ATTRIBUTION_SOURCE,
    columns: {...headings({marketing_channel: 'Channel or status', share_of_orders_shown: 'Share of valid orders'}),
      attributed_orders: {column_title: 'Orders'}},
    settings: showing(['marketing_channel', 'attributed_orders', 'share_of_orders_shown', 'eligible_order_count', 'assigned_share', 'placeholder_share'], ['marketing_channel', 'attributed_orders', 'share_of_orders_shown']),
    description: 'All valid orders count once. Orders without signals, without a primary channel or with conflicting evidence remain visible. Beyond 95 channels, the rest are combined.'},
  {key:'assignment_summary', name:'Primary labels on valid orders', table:'obt_orders', date:'order_processed_at_local_datetime',
    dateAlias:'selected_calendar.date', requires:ATTRIBUTION_SOURCE,
    columns: headings({assigned_share:'Any primary label',placeholder_share:'(other) or (none)'}),
    // Keep the existing standalone question ID when upgrading an installation.
    variants:[{key:'assigned_share',name:'One label incl. placeholders',display:'scalar',settings:neutralScalar('assigned_share')}],
    description: 'Both percentages use all valid orders. One label includes orders labeled (other) or (none).'},
  {key: 'eligible_order_total', name: 'All valid orders', table: 'obt_orders', date: 'order_processed_at_local_datetime', requires: ELIGIBLE_ORDERS_SOURCE,
    description: 'Valid orders processed on the selected dates, each counted once. A selection with no qualifying orders shows zero.',
    columns: headings({eligible_order_count: 'Eligible orders'}), display: 'scalar', settings: neutralScalar('eligible_order_count')},
  {key: 'subscription_list', name: 'Recently created subscriptions', table: 'obt_subscriptions', date: 'subscription_created_date',
    dateAlias: 'selected_calendar.date',
    requires: {obt_subscriptions: ['sm_store_id', 'subscription_id', 'subscription_status', 'subscription_created_at', 'subscription_created_date']},
    columns: headings({subscription_id: 'Subscription', subscription_status: 'Status', created_utc: 'Created (UTC)'}),
    description: 'The latest 100 subscriptions by published signup date. Timestamps are shown in UTC.'},
  {key: 'ticket_arrivals', name: 'Tickets received by creation date', table: 'obt_customer_support_tickets', date: 'ticket_created_at_local_datetime',
    dateAlias: 'selected_calendar.date', dateField: {table: SUMMARY, column: 'date'},
    requires: {obt_customer_support_tickets: ['sm_store_id', 'sm_ticket_key', 'ticket_created_at', 'ticket_created_at_local_datetime', 'is_ticket_spam']},
    description: 'Incoming ticket volume by local creation date. Spam is excluded.', display: 'bar',
    settings: {'graph.dimensions': ['day'], 'graph.metrics': ['tickets_received'],
      'graph.x_axis.title_text': 'Creation date', 'graph.y_axis.title_text': 'Tickets', 'graph.colors': ['#509EE3'], series_settings: {tickets_received: {title: 'Tickets received', color: '#509EE3'}}}},
  {key: "subscriber_movement", name: "Subscriber movement", table: "rpt_subscriptions_performance_daily", date: "date",
    requires: {"rpt_subscriptions_performance_daily": ["sm_store_id", "date", "subscribers_active", "subscribers_first_time", "subscribers_returning", "churn_active", "churn_passive"]},
    description: "Unique subscriber activity by day. One subscriber can hold several subscriptions.",
    settings: {...showing(["day","first_time_people","returning_people","active_losses","passive_losses","active_people"]), "table.column_widths": [134, 92, 118]},
    columns: headings({"day": "Date", "active_people": "People with active subscriptions", "first_time_people": "New", "returning_people": "Returning", "active_losses": "Subscribers lost (active)", "passive_losses": "Subscribers lost (passive)"})},
  {key: "subscriber_cohorts", name: "Subscriber retention by signup month", table: "rpt_subscription_signup_cohort_retention",
    requires: {"rpt_subscription_signup_cohort_retention": ["sm_store_id", "cohort_month", "months_since_signup", "reporting_timezone", "cohort_size", "retained_subscribers"]},
    description: "Compare equally mature months. Each cell is the percentage of the original signup cohort retained. A blank means the month is incomplete or has no measurable cohort. Only completed calendar months are shown in each store’s reporting timezone.",
    columns: headings({"signup_month": "Signup month", "people": "Cohort size", "month_1": "Month 1 (%)", "month_2": "Month 2 (%)", "month_3": "Month 3 (%)", "month_6": "Month 6 (%)", "month_12": "Month 12 (%)"}),
    settings: {'table.column_formatting': [{...heat('rate')['table.column_formatting'][0], min_type: 'custom', min_value: 0, max_type: 'custom', max_value: 100, columns: ['month_1','month_2','month_3','month_6','month_12']}]}},
  {key: "cancel_reasons", name: "Why subscriptions ended", table: "obt_subscriptions", date: "subscription_cancelled_date",
    requires: {"obt_subscriptions": ["sm_store_id", "platform", "subscription_id", "subscription_cancelled_date", "cancellation_reason", "product_title", "sku", "variant_id", "order_interval_frequency", "order_interval_unit"]},
    description: "Cancellations by recorded reason, product variant and billing cadence in the selected period. This breakdown includes subscriptions cancelled on their signup day. Only Skio includes these same-day cancellations in movement totals. Unrecorded reasons stay visible. Above 100 combinations, the rest are combined in All other, listed last. Save rates require cancellation-flow entries and outcomes.",
    settings: showing(["reason", "ended", "product", "variant", "cadence"]),
    columns: headings({"reason": "Cancellation reason", "product": "Product","variant":"Variant", "cadence": "Billing cadence", "ended": "Subscriptions ended"})},
  {key: "mrr_exposure", currencyBasis: "source", name: "Current MRR and recovery by provider", table: "dim_subscriptions", hideWhenEmpty: true,
    requires: {"dim_subscriptions": ["sm_store_id", "platform", "subscription_currency_code", "subscription_mrr", "is_dunning", "is_active", "is_bundle_component"]},
    description: "Known monthly revenue by provider and currency as of now, whatever the selected dates, excluding bundle components. Recovery inside active MRR already counts toward the total (including Recharge retries). Other recovery can include failed Skio payments. Blank recovery means unsupported. Check unknown amounts before forecasting.",
    settings: showing(["platform", "currency", "monthly_run_rate", "active_recovery_mrr", "at_risk_mrr", "unknown_mrr_subscriptions", "excluded_bundles"]),
    columns: headings({"platform":"Provider", "active_recovery_mrr":"Recovery inside active MRR", "currency": "Currency", "monthly_run_rate": "Known monthly run rate", "unknown_mrr_subscriptions": "Subscriptions with unknown run rate", "at_risk_mrr": "Recovery outside active MRR", "excluded_bundles": "Excluded bundle components"})},
  {key: "collections", currencyBasis: "source", name: "Collected subscription revenue", table: "obt_subscription_charges", date: "charge_process_date",
    requires: {"obt_subscription_charges": ["sm_store_id", "charge_process_date", "charge_currency_code", "charge_sequence", "charge_net_amount", "is_settled_charge"]},
    description: "Settled Recharge charges net of refunds, by processing date and currency, largest first. Checkout and recurring charges are listed separately. Settled charges counts those with a positive net payment.",
    settings: showing(["billing_type", "collected", "currency", "settlements"]),
    columns: headings({"currency": "Currency", "billing_type": "Billing type", "settlements": "Settled charges", "collected": "Collected net of refunds"})},
  {key: "billing_totals", currencyBasis: "source", name: "Failed and scheduled charge totals", table: "obt_subscription_charges",
    requires: BILLING_SOURCE,
    description: "Every failed charge that will be retried or was due in the last 30 days, and every charge scheduled in the next 30 days, by currency. The list below shows the newest 50 failures and the soonest 50 scheduled charges.",
    columns: headings({"billing_state": "Billing status", "currency": "Currency", "charges": "Charges", "amount_due": "Amount due"})},
  {key: "billing_queue", currencyBasis: "source", name: "Current Recharge billing queue", table: "obt_subscription_charges",
    requires: BILLING_SOURCE,
    description: "The newest 50 failed charges that will be retried or were due in the last 30 days, then the soonest 50 charges scheduled in the next 30 days. The totals above count every one. Examine the error and next retry. Scheduled amounts may change before collection.",
    settings: showing(["billing_state", "amount_due", "currency", "failure", "charge", "due", "retry"]),
    columns: headings({"billing_state": "Billing status", "charge": "Charge", "due": "Scheduled date", "currency": "Currency", "amount_due": "Charge amount", "failure": "Failure reason", "retry": "Next retry (UTC)"})},
  {key: "first_renewal", name: "First paid renewal within 90 days", table: "obt_subscription_charges",
    requires: {"obt_subscription_charges": ["sm_store_id", "subscriber_id", "is_settled_charge", "charge_net_amount", "charge_processed_at", "charge_process_date", "charge_id", "charge_sequence", "reporting_timezone"]},
    description: "Completed 90-day observation windows from the subscriber’s first settled charge with positive net payment. A recurring charge with a positive net payment on a later day within the window counts once. Zero-dollar and fully refunded charges are excluded. Subscribers without a stable ID are excluded.",
    settings: showing(["signup_month", "renewal_pct", "renewed_people", "eligible_people"]),
    columns: headings({"signup_month": "First payment month", "eligible_people": "Eligible subscribers", "renewed_people": "Paid renewal within 90 days", "renewal_pct": "Renewal (%)"})},
  {key: "cohort_value", currencyBasis: "source", name: "Collected value per acquired subscriber", table: "obt_subscription_charges",
    requires: {"obt_subscription_charges": ["sm_store_id", "subscriber_id", "charge_net_amount", "charge_currency_code", "charge_process_date", "is_settled_charge"], "obt_subscriptions": ["sm_store_id", "platform", "subscriber_id", "subscription_created_date", "reporting_timezone"]},
    description: "Settled Recharge revenue per original Recharge subscriber over their first 90 calendar days, by charge currency. Includes subscribers with no collected revenue in that currency. Only mature signup cohorts with linked charge coverage appear.",
    settings: {...showing(["signup_month", "value_per_person", "currency", "people", "store_id"]), 'table.column_widths': [112, 148, 80, 96, 100]},
    columns: headings({"signup_month": "Signup month", "currency": "Currency", "people": "Cohort size", "value_per_person": "90-day revenue / person"})},
  {key: "stock_cover", name: "Which variants will run out first?", table: "obt_inventory_positions", hideWhenEmpty: true,
    requires: {"obt_inventory_positions": [...inventoryFields, 'sm_product_variant_key', 'product_title', 'product_variant_title', 'sku', 'inventory_snapshot_at'], "obt_order_lines": ["sm_store_id", "sm_product_variant_key", "source_system", "order_line_quantity", "is_order_sm_valid", "order_processed_at_local_datetime"]},
    description: "Eligible stock across the store divided by average daily gross units ordered over the last 28 completed days through the source systems that hold that stock. Units sold through other sources are listed beside it and do not count. Unmatched positions are excluded. Blank cover with zero units sold means no recent sales from the stock's sources.",
    settings: showing(["product", "variant", "cover_days", "stock_timing", "sales_status", "available_units", "sold_units", "other_source_units", "variant_key", "store_id"],
      ["product", "variant", "cover_days", "stock_timing", "sales_status", "available_units", "sold_units", "other_source_units", "store_id"]),
    columns: {...headings({"product": "Product", "variant": "Variant", "variant_key": "Variant key", "available_units": "Available units", "sold_units": "Units sold in 28 days", "other_source_units": "Units sold through other sources", "stock_timing": "Stock observations", "sales_status": "Sales basis"}), cover_days: {column_title: "Days of cover", decimals: 1}}},
  {key: "renewal_stock", name: "Stock for upcoming renewals", table: "dim_subscriptions",
    requires: {"dim_subscriptions": ["sm_store_id", "subscription_id", "platform", "is_active", "subscription_next_charge_scheduled_date", "subscription_quantity", "reporting_timezone"], "obt_subscriptions": ["sm_store_id", "subscription_id", "platform", "sm_product_variant_key", "product_title", "sku"], "obt_inventory_positions": [...inventoryFields, 'sm_product_variant_key', 'product_variant_title', 'sku']},
    description: "Next scheduled renewal per active subscription over the next 30 days. Compares matched variants across the store. Unmatched or unavailable stock is unknown. Orders, skips and replenishments can change this estimate.",
    settings: {...showing(["product", "short_units", "stock_status", "next_due", "sku", "variant", "due_units", "available_units", "variant_key", "store_id"],
      ["product", "variant", "stock_status", "short_units", "due_units", "available_units", "next_due", "sku","store_id"]), 'table.column_widths': [117, 94, 117],
      'table.column_formatting': [{id: 0, columns: ['short_units'], type: 'single', operator: '>', value: 0, color: DOWN, highlight_row: false}]},
    columns: {...headings({"sku": "SKU", "variant": "Variant", "variant_key": "Variant key", "due_units": "Units due", "available_units": "Available units", "short_units": "Shortfall", "next_due": "Next due"}), product: {column_title: "Product", text_wrapping: true}, stock_status: {column_title: "Stock check", text_wrapping: true}}},
  {key: "service_quality", name: "Resolution time and satisfaction by team", table: "obt_customer_support_tickets", date: "ticket_closed_at_local_datetime",
    requires: {"obt_customer_support_tickets": [...CLOSED_TICKET_FIELDS, "sm_ticket_key", "source_system", "ticket_assignee_team_name", "ticket_communication_channel", "ticket_created_at", "ticket_csat_score", "is_ticket_one_touch"],
      "obt_customer_support_ticket_messages": AGENT_REPLY_FIELDS},
    description: "Closed by close date, excluding spam. Median resolution counts tickets with a public agent reply between creation and close. Richpanel treats all messages as public and Gorgias can default missing visibility to public. Single-message closures count one message total, even without an agent response. CSAT uses scored tickets.",
    settings: showing(["team", "resolution_hours", "csat", "responses", "channel", "closed_count", "agent_handled", "single_message_pct", "csat_response_rate", "source_system"]),
    columns: headings({"source_system": "Help desk", "team": "Team", "channel": "Channel", "closed_count": "Closed tickets", "resolution_hours": "Estimated agent-handled median (h)", "agent_handled": "Agent-handled", "single_message_pct": "Single-message closures (%)", "csat": "Avg CSAT", "responses": "CSAT responses", "csat_response_rate": "CSAT response rate (%)"})},
  {key: "closed_tickets", name: "Tickets closed by day", table: "obt_customer_support_tickets", date: "ticket_closed_at_local_datetime",
    requires: {"obt_customer_support_tickets": [...CLOSED_TICKET_FIELDS, "sm_ticket_key"]},
    description: "Closed tickets by local close date, spam excluded: the ones resolution time and satisfaction count. Missing close time are counted separately. Compare with tickets opened during the same period.",
    columns: headings({"day": "Date", "closed_count": "Tickets closed"}), display: "bar", settings: {"graph.dimensions": ["day"], "graph.metrics": ["closed_count"], "graph.x_axis.title_text": "Close date", "graph.y_axis.title_text": "Tickets", "graph.colors": ["#88BF4D"], "series_settings": {"closed_count": {"title": "Tickets closed", color: "#88BF4D"}}}},
  {key: "undated_closures", name: "Missing close time", table: "obt_customer_support_tickets", date: "ticket_created_at_local_datetime",
    dateAlias: 'selected_calendar.date', dateField: {table: SUMMARY, column: 'date'},
    requires: {"obt_customer_support_tickets": ["sm_store_id", "ticket_created_at", "ticket_created_at_local_datetime", "ticket_status", "ticket_closed_at", "is_ticket_spam"]},
    description: "Tickets created in the selected period that the help desk marks closed without a close time. Tickets closed and resolution time do not count them.",
    display: "scalar", settings: neutralScalar("undated_closed")},
  {key: "first_reply", name: "Time to first recorded agent response", table: "obt_customer_support_tickets", date: "ticket_created_at_local_datetime",
    dateAlias: 'selected_calendar.date', dateField: {table: SUMMARY, column: 'date'},
    requires: {"obt_customer_support_tickets": ["sm_store_id", "sm_ticket_key", "source_system", "ticket_created_at", "is_ticket_from_agent", "ticket_created_at_local_datetime", "ticket_communication_channel", "is_ticket_spam", "ticket_status", "ticket_updated_at", "ticket_closed_at", "ticket_last_message_at"], "obt_customer_support_ticket_messages": AGENT_REPLY_FIELDS},
    description: "Customer tickets by creation date, excluding spam. Time to the first agent message marked public at or after creation. Richpanel treats all messages as public and Gorgias can default missing visibility to public. Tickets still waiting count at their wait so far, so while any wait the median is a lower bound that can still rise; a ticket closed without a response is left out. Counts show response coverage by desk. First replies within 24 hours counts only tickets created at least 24 hours before the latest update, so each outcome is final; a ticket still waiting counts as late.",
    settings: showing(["source_system", "channel", "first_reply_hours", "replied_within_target_share", "replied_count", "opened_count"]),
    columns: headings({"source_system": "Help desk", "channel": "Channel", "opened_count": "Tickets opened", "replied_count": "Recorded responses", "first_reply_hours": "Estimated median first reply (hours)", "replied_within_target_share": "First replies within 24 hours"})},
  {...journey, key: 'journey_health', name: 'Online cohort coverage',
    description: 'First purchase means the first valid order. Comparable orders have a single purchase event and one full channel credit under each model. Returns start and finish on the same channel with another credited channel between.',
    columns: headings({coverage:'Coverage', orders:'Orders', share_of_total:'Share', switched:'Switched channels', returned:'Returned to opener'})},
  {...journey, key: 'channel_roles', name: 'Comparable cohort credit',
    description: 'Same comparable online orders across all three models. Linear splits credit among valid touches. Middle only counts orders with linear credit away from both endpoints. Select a channel to see its starting and ending paths.',
    columns: headings({channel:'Channel', first_credit:'First', linear_credit:'Linear', last_credit:'Last', credit_change:'Last − first', assists:'Middle only'})},
  {...journey, key: 'journey_paths', name: 'Cohort paths and purchase lag',
    description: 'Top 100 pairs by orders. The selected channel may open or close the journey. Lag starts at the first valid channel touch. Timed orders have a known lag.',
    columns: headings({opener:'First touch', closer:'Last touch',orders:'Orders',multiple_channels:'Multiple channels',same_day:'Same day',after_week:'Over 7 days',measured:'Timed orders'})},
  {...journey, key: 'journey_evidence', name: 'Cohort labels vs. first touch',
    requires: JOURNEY_EVIDENCE,
    description: 'Top 100 pairs. Each valid online order counts once. Post-purchase survey evidence and discounts can overlap. Select a primary label to inspect an example order for that pair.',
    settings:showing(['primary_label','discovery','orders','survey_orders','discount_orders','order_key'],['primary_label','discovery','orders','survey_orders','discount_orders']),
    columns: headings({primary_label:'Primary label',discovery:'First touch or status',orders:'Orders',survey_orders:'Survey evidence',discount_orders:'Discount code'})},
  {...journey, key:'journey_order', name:'Select a label above for evidence',
    requires: {...JOURNEY_SOURCE, fct_order_attribution_signals: [...ORDER_EVIDENCE_FIELDS, 'order_processed_at', 'attribution_signal_parsed']},
    description: 'Evidence for the selected example within the active online cohort, store and dates. Select a label again after changing the cohort.'},
  {key:'paid_attribution', experimental:true,table:'rpt_ad_attribution_performance_daily',date:'date',name:'Creative credit by touch date',
    requires:{rpt_ad_attribution_performance_daily:['sm_store_id','date','source_system','ad_campaign_name','ad_name','ad_group_id','ad_group_name','ad_id','ad_campaign_id','sm_channel','ad_campaign_tactic','waterfall_level','ad_spend','ad_platform_reported_conversions','sm_first_touch_conversions','sm_linear_conversions','sm_last_touch_conversions']},
    description:'Top 100 placements by spend. List shares cover all displayed placements together, divided by the full filtered spend or last-touch credit. Matching names show campaign / ad group / ad IDs. Brand, channel-only and non-DTC rows retain spend without modeled credit. Recent touch dates may still gain credit. Platform claims can overlap.',
    settings: showing(['creative','spend','platform_conversions','first_credit','linear_credit','last_credit','platform','campaign','credit_scope','placement_count','listed_spend_share','listed_last_share']),
    columns: headings({platform:'Platform',campaign:'Campaign',creative:'Creative',credit_scope:'Scope',spend:'Spend',platform_conversions:'Platform conversions',first_credit:'First credit',linear_credit:'Linear credit',last_credit:'Last credit',placement_count:'Total placements',listed_spend_share:'List share of spend',listed_last_share:'List share of last credit'})},
  {key: "model_comparison", experimental: true, name: "All published journey credit", table: "obt_purchase_journeys_with_mta_models", date: "purchase_local_datetime",
    requires: {"obt_purchase_journeys_with_mta_models": ["sm_store_id", "purchase_local_datetime", "dimension_value", "first_touch_conversion_impact", "last_touch_conversion_impact"]},
    description: "All published journeys including orders outside the valid online cohort. Warehouse purchase-journey credit by marketing channel within the configured lookback (default 120 days). Date selection uses purchase date. Channels are ranked by combined credit. Above 100 channels, the rest are combined in All other channels, listed last.",
    columns: headings({"channel": "Channel", "first_credit": "First touch", "last_credit": "Last touch"})},
  // Multi-touch attribution: the four modules of SourceMedium's MTA dashboard over the published journeys
  // (purchase date) and ad attribution (touch date). The Model dimension and Minimum distinct values
  // filters choose the journeys (foundation/sql/include/mta_journeys.sql).
  // Attribution health: valid Online DTC orders by processed date, renewals left out unless included
  // (foundation/sql/include/mta_health_orders.sql), as on the App Starter's Attribution health.
  {...MTA_HEALTH, key: 'mta_health', name: 'Orders attribution can credit',
    description: 'Valid Online DTC orders in range (renewals excluded unless you include them or select Recurring), then how many have a tracked journey, how many each dimension can credit (at least one valid touch there; for channel, ad, campaign and ad group, one that is not email or SMS), and how many have a recorded visit before the purchase. Shares are of all the orders and their net revenue. Model analysis uses these same orders. Its dimension and minimum can narrow the selection.',
    columns: headings({dimension: 'Measure', orders: 'Orders', order_share: 'Share of orders', revenue: 'Revenue', revenue_share: 'Share of revenue'})},
  {...MTA_HEALTH, key: 'mta_reasons', name: 'Why orders cannot be credited to a channel',
    description: 'Each order not creditable to a channel falls in the first reason that applies, checked in this order: no tracked journey; no qualifying visit before the purchase, as with most renewals; email or SMS with no creditable channel touch; a touch tagged (UTM source or medium, or referrer) that no channel rule matched; a channel the models never credit, such as brand search; or only untagged visits. Worth checking can be a tracking gap. Not credited by design needs no fix. An order that fits several counts under the first, so its later tags are not listed. (not set) counts as no tag. With the creditable orders they add up to every order.',
    columns: headings({reason: 'Reason', reason_group: 'Group', orders: 'Orders', order_share: 'Share of orders', revenue: 'Revenue'})},
  {...MTA_HEALTH, key: 'mta_examples', name: 'Recent orders behind each gap',
    description: 'Up to 25 orders per reason. Visit example shows one unmatched tag or excluded channel. Order tags can differ. Use the order key to check the evidence before requesting a mapping.',
    columns: headings({reason: 'Reason', order_key: 'Order key', source_system: 'Tracking source', visit_example: 'Visit example', source_medium: 'Order source / medium',
      campaign: 'Campaign', referrer: 'Referral domain', landing_page: 'Landing page', revenue: 'Net revenue', next_step: 'Next step'})},
  {...MTA_HEALTH, key: 'mta_compare', name: 'Order source vs. journey last touch',
    requires: {obt_orders: MTA_ORDERS, fct_order_attribution_signals: ATTRIBUTION_SOURCE.fct_order_attribution_signals,
      [MTA_JOURNEYS]: ['sm_store_id', 'purchase_sm_order_key', 'purchase_local_datetime', 'sm_event_name', 'dimension_value', 'sm_is_purchase_attributable_by', 'last_touch_conversion_impact']},
    description: 'The channel chosen from the order\'s own evidence against the last visit the models can credit. Different channel: the models credit both, and they are not the same. Order source the models don\'t credit: no journey in the dates credits that channel with a last touch, such as brand search, email or a survey answer, so the two could not have matched. No journey credit: the journey is missing, incomplete or conflicting. No clear order source: the order names more than one channel or none, as with a direct visit. A different channel does not mean incremental revenue.',
    columns: headings({comparison: 'Result', orders: 'Orders', revenue: 'Net revenue', order_key: 'Example order key',
      order_source: 'Example order source', journey_last: 'Example journey last touch'})},
  {...MTA_HEALTH, key: 'mta_sources', name: 'Orders by tracking source',
    description: 'One source per order: the most complete journey when several tools recorded the purchase, so a drop can mean another tool recorded more. Orders with no tracked journey are one row.',
    columns: headings({source_system: 'Tracking source', orders: 'Orders', order_share: 'Share of orders', revenue: 'Revenue', visited_share: 'With a visit before purchase', creditable_share: 'Creditable to a channel'})},
  {...MTA_MODEL, key: 'mta_model_totals', name: 'Modeled purchases', display: 'scalar', settings: neutralScalar('modeled_purchases'),
    description: 'Valid Online DTC orders in the same selection as Health, attributable in the Model dimension with at least Minimum distinct values, and the first- and last-touch values selected.',
    variants: [{key: 'mta_attributable_revenue', name: 'Attributable revenue', display: 'scalar', settings: neutralScalar('attributable_revenue')}]},
  {...MTA_MODEL, key: 'mta_depth', name: 'Modeled purchases by distinct values',
    description: 'How many distinct values of the Model dimension each modeled journey touched. Three visits from one landing page are one value. Models can differ counts the purchases with more than one value, or whose last touch credits a different value than the first. Every model credits the rest to the same value.',
    columns: headings({distinct_values: 'Distinct values', purchases: 'Purchases', purchase_share: 'Share of purchases', revenue: 'Revenue', can_differ: 'Models can differ'})},
  {...MTA_MODEL, key: 'mta_models', name: 'Credit by model',
    description: 'Revenue and purchases each value of the Model dimension earns in the modeled journeys. First touch credits the earliest valid touch, last touch the latest, linear splits each order equally across its valid touches, so each model adds up to the modeled revenue. First to last change is last-touch revenue minus first-touch revenue. Last touch can also credit an ad, ad group or campaign through visits the other two models never credit, such as brand search; purchases with only those visits are left out. Ranked by linear revenue; above 100 values, the first 99 are listed and the rest are combined in All other values, listed last.',
    // First- and last-touch purchases stay in the results but off the table, so every column fits at desktop width.
    settings: {...showing(['dimension_value', 'first_revenue', 'linear_revenue', 'last_revenue', 'first_to_last_change', 'linear_conversions', 'first_conversions', 'last_conversions'],
      ['dimension_value', 'first_revenue', 'linear_revenue', 'last_revenue', 'first_to_last_change', 'linear_conversions']),
      'table.column_widths': [220, 160, 160, 160, 160, 160]},
    columns: headings({dimension_value: 'Value', first_revenue: 'First-touch revenue', linear_revenue: 'Linear revenue', last_revenue: 'Last-touch revenue',
      first_to_last_change: 'First to last change', first_conversions: 'First-touch purchases', linear_conversions: 'Linear purchases', last_conversions: 'Last-touch purchases'})},
  {...MTA_MODEL, key: 'mta_models_chart', name: 'Revenue by model', display: 'bar',
    description: 'The ten values of the Model dimension with the most linear revenue, under each model. Credit by model has the rest.',
    settings: {'graph.dimensions': ['dimension_value'], 'graph.metrics': ['first_revenue', 'linear_revenue', 'last_revenue'],
      'graph.x_axis.labels_enabled': false, 'graph.y_axis.title_text': 'Revenue',
      series_settings: {first_revenue: {title: 'First touch'}, linear_revenue: {title: 'Linear'}, last_revenue: {title: 'Last touch'}}}},
  {...MTA_MODEL, key: 'mta_days', name: 'Days to conversion by first touch',
    description: 'Average days from the first valid touch in the Model dimension to the purchase, by that first-touch value, over the modeled journeys. Each dimension measures from its own first valid touch. Ranked by purchases; above 100 values, the first 99 are listed and the rest are combined in All other values, listed last.',
    columns: headings({first_value: 'First-touch value', purchases: 'Purchases', average_days: 'Average days', revenue: 'Revenue'})},
  {key: 'mta_ads', experimental: true, name: 'Ad creative credit and ROAS', table: 'rpt_ad_attribution_performance_daily', date: 'date',
    requires: {rpt_ad_attribution_performance_daily: ['sm_store_id', 'date', 'sm_channel', 'source_system', 'waterfall_level', 'ad_id', 'ad_name',
      'ad_campaign_name', 'ad_campaign_tactic', 'ad_creative_image_url', 'ad_spend', 'sm_first_touch_revenue', 'sm_linear_revenue',
      'sm_last_touch_revenue', 'ad_platform_reported_revenue']},
    description: 'Online DTC ads by touch date: first-touch revenue lands on the first interaction, last-touch on the final one, linear across every interaction, within 120 days. Brand campaigns get no credit and are left out. Not matched to a specific ad comes first: credit for visits matched only to a campaign or ad group, and spend the platform reports above the ad. It has no ROAS, because most of the spend behind its credit is on the ads. Platform revenue is what the platform claims and can overlap. ROAS is credited revenue divided by spend. Then the 200 ads with the most spend, and the rest as All other ads, so the rows add up to all the spend and credit. Totals differ from Credit by model, which counts by purchase date and leaves out renewals and some last-touch purchases. An ad whose name several ads share starts with the last six digits of its ad ID.',
    settings: {...showing(['image_url', 'ad_name', 'platform', 'spend', 'first_revenue', 'linear_revenue', 'last_revenue', 'linear_roas', 'platform_revenue',
      'ad_id', 'campaign', 'tactic', 'first_roas', 'last_roas', 'ad_count'], ['image_url', 'ad_name', 'platform', 'spend', 'first_revenue', 'linear_revenue',
      'last_revenue', 'linear_roas', 'platform_revenue']),
      'table.column_widths': [76, 200, 96, 100, 104, 104, 104, 112, 140]},
    columns: {image_url: image, ...headings({ad_name: 'Ad', platform: 'Platform', ad_id: 'Ad ID', campaign: 'Campaign', tactic: 'Campaign tactic', spend: 'Spend',
      first_revenue: 'First touch', last_revenue: 'Last touch', linear_revenue: 'Linear', platform_revenue: 'Platform revenue',
      first_roas: 'First-touch ROAS', last_roas: 'Last-touch ROAS', linear_roas: 'Linear ROAS', ad_count: 'Total ads'})}},
  {key: 'fulfillment_history', name: 'Open Shopify orders by day', table: 'rpt_fulfillment_backlog_daily', date: 'snapshot_date',
    requires: {rpt_fulfillment_backlog_daily: ['sm_store_id','snapshot_date','open_count','observed_at']}, description: 'Outstanding Shopify orders each day, counted as the current worklist counts them, from the Shopify updates synced by then. A day is blank if any store observed in the selected period lacks an observation that day.',
    columns: headings({observed_utc: 'Latest Shopify update'}),
    display: 'bar', settings: {'graph.dimensions': ['snapshot_date'], 'graph.metrics': ['open_count'], 'graph.x_axis.title_text': 'Snapshot date (UTC)', 'graph.y_axis.title_text': 'Open orders', series_settings: {open_count: {title: 'Open orders'}}}},
  {key: 'support_history', name: 'Open support tickets by day', table: 'rpt_support_backlog_daily', date: 'snapshot_date',
    requires: {rpt_support_backlog_daily: ['sm_store_id','snapshot_date','open_count','observed_at','source_system']}, description: 'Open Gorgias and Richpanel tickets, spam excluded, as of each help desk’s latest update that day. A day is blank if any store and help desk observed in the selected period lacks an observation that day.',
    columns: headings({observed_utc: 'Latest help desk update'}),
    display: 'bar', settings: {'graph.dimensions': ['snapshot_date'], 'graph.metrics': ['open_count'], 'graph.x_axis.title_text': 'Snapshot date (UTC)', 'graph.y_axis.title_text': 'Open tickets', series_settings: {open_count: {title: 'Open tickets'}}}},
  {key: "shipping_speed", name: "Weekly shipping times (estimated median hours)", table: "rpt_shopify_order_fulfillment", date: "order_created_at",
    dateAlias: 'selected_calendar.date', dateField: {table: SUMMARY, column: 'date'},
    requires: {"rpt_shopify_order_fulfillment": ["sm_store_id", "order_created_at", "first_fulfilled_at", "first_in_transit_at", "first_delivered_at", "order_fulfillment_status", "fulfillable_quantity"]},
    description: "Orders created on the selected days in their store’s time zone. Hours to first shipment run from order creation to the first observed successful fulfillment. Transit runs from that shipment’s observed dispatch to delivery; later shipments are not timed. Orders still open or in transit count at their time so far, so a week with any still running shows a lower bound that can still rise; an order with nothing left to ship is left out. Counts show finished timings. Shipped within 48 hours counts only orders created at least 48 hours before the latest update, so each outcome is final; an order still open counts as late.",
    settings: showing(["created_week", "fulfill_hours", "shipped_within_target_share", "transit_hours", "eligible_orders", "observed_ships", "observed_deliveries"]),
    columns: headings({"created_week": "Order creation week", "eligible_orders": "Eligible orders", "observed_ships": "Observed first shipments", "fulfill_hours": "Hours to first shipment", "shipped_within_target_share": "Shipped within 48 hours", "observed_deliveries": "Observed transit times", "transit_hours": "Transit hours, first shipment"}),
    variants: [{key: 'shipping_speed_trend', name: 'Estimated median shipping times (hours)', display: 'line', settings: {
      'graph.dimensions': ['created_week'], 'graph.metrics': ['fulfill_hours', 'transit_hours'],
      'graph.x_axis.scale': 'ordinal', 'graph.x_axis.title_text': 'Order creation week', 'graph.y_axis.title_text': 'Estimated median hours', 'graph.y_axis.auto_split': false, 'graph.show_values': true, series_settings: {fulfill_hours: {title: 'To first shipment'}, transit_hours: {title: 'In transit'}}}}]},
  {key:'module_availability',name:'Data availability by store',table:DICTIONARY,metadata:true,requires:{[DICTIONARY]:['sm_store_id','table_name','dataset_name','table_has_data']},columns: {...headings({sm_store_id: 'Store', availability: 'Status'}), report_data: {column_title: 'Data', text_wrapping: true},
      status_detail: {column_title: 'Status / next step', text_wrapping: true, view_as: 'link', link_url: '{{connector_url}}'}},
    settings: {...showing(['sm_store_id', 'report_data', 'status_detail', 'availability', 'connect_action', 'table_name', 'connector_url'],
      ['sm_store_id', 'report_data', 'status_detail']), 'table.column_widths': [76, 102, 182]},
    description: 'Every source the dashboards read, for each store. Missing and unpublished sources appear first. Select Connect to open the store’s customer workspace. Coverage is independent of report dates.'},
  {key: 'data_health', name: 'Latest published data by source', table: DICTIONARY, metadata: true,
    description: 'The latest published data date of every table the dashboards read, oldest first. With several stores, each date is the oldest store\'s, and a table is fresh only when every store\'s is. Pipeline freshness, period completeness and quality checks are not published.'},
  {key: 'metric_catalog', name: 'Published metrics', table: 'dim_semantic_metric_catalog', metadata: true,
    settings: {...showing(['metric_label', 'metric_description', 'metric_unit', 'metric_category', 'metric_name', 'source_model', 'time_basis', 'also_known_as', 'calculation']),
      'table.column_widths': [136, 320]}, columns: {metric_label: {text_wrapping: true}, metric_description: {text_wrapping: true}, calculation: {text_wrapping: true}},
    description: 'SourceMedium\'s published metric definitions (aliases fold into their primary metric). Search by name, label or description.'},
  {key: 'field_dictionary', name: 'Field dictionary', table: DICTIONARY, metadata: true,
    settings: {...showing(['column_name', 'column_description', 'data_type', 'value_format', 'is_key_column']), 'table.column_widths': [143, 207]},
    columns: {column_name: {text_wrapping: true}, column_description: {text_wrapping: true}},
    description: 'Fields of the selected published source, from the data dictionary. Search by name or description.'},
  // Start here: the presets for each destination, as literal rows (`literal`: no table read).
  ...START.map(entry => ({key: entry.key, name: `${entry.name} questions`, table: entry.table, literal: true, sql: presetSql(entry.key),
    ...(entry.requires ? {requires: entry.requires} : {}), ...(entry.several ? {several: true} : {}),
    settings: showing(Object.keys(presetRows(entry.key)[0]), ['preset', 'preset_question']),
    description: `Common questions answered on ${entry.name}. Select one to open it with its filters set; they stay yours to change.`})),
];

/** Column headings Metabase shows instead of the SQL alias. */
export const columnTitles = {
  preset: 'Starting point', preset_question: 'Question',
  date: 'Date', period: 'Period', start_date: 'From', end_date: 'To', comparison_date: 'Comparison date',
  days_with_rows: 'Days with rows', net_revenue: 'Net revenue', gross_revenue: 'Gross revenue', summary_orders: 'Orders',
  net_revenue_per_summary_order: 'Revenue / order', net_revenue_per_order: 'Revenue / order',
  ad_spend: 'Ad spend', mer: 'MER', sessions: 'Sessions', purchase_type: 'Purchase type', measure: 'Measure', amount: 'Amount',
  amount_difference: 'Change', net_revenue_difference: 'Revenue change',
  period_net_revenue: 'Net revenue', period_summary_orders: 'Orders', period_ad_spend: 'Ad spend', period_mer: 'MER',
  net_revenue_change: 'Net revenue change', summary_orders_change: 'Orders change', ad_spend_change: 'Ad spend change',
  mer_change: 'MER change', store_id: 'Store ID', store_name: 'Store', store_currency: 'Currency', brand_name: 'Brand',
  logo_url: 'Logo', time_zone: 'Time zone', latest_date: 'Latest summary date',
  discounts: 'Discounts', demand_before_returns: 'Demand before returns', refunds: 'Refunds', spend_per_order: 'Spend / order',
  spend_per_session: 'Spend / session', spend_share_of_revenue: 'Spend / net revenue', new_revenue: 'New purchase revenue',
  new_orders: 'New purchase orders', new_revenue_per_order: 'New revenue / order', repeat_revenue: 'Repeat purchase revenue',
  repeat_orders: 'Repeat purchase orders', repeat_revenue_per_order: 'Repeat revenue / order', repeat_share_of_revenue: 'Repeat share of new + repeat',
  ad_platform: 'Ad platform', ad_account_id: 'Account ID', ad_campaign_id: 'Campaign ID', campaign_name: 'Campaign',
  creative_id: 'Creative ID', creative_title: 'Creative', creative_body: 'Body', call_to_action: 'Call to action', ad_url: 'Ad',
  creative_format: 'Format', first_spend: 'First spend', launched: 'Launched', creatives: 'Creatives',
  new_creatives: 'New creatives', platform_roas_change: 'ROAS change',
  asset_role: 'Asset type', asset_text: 'Copy', video_url: 'Video', destination_url: 'Destination', asset_video_id: 'Video ID', asset_id: 'Asset ID', ad_id: 'Ad ID', creative_key: 'Platform / creative ID',
  image_url: 'Image', channel: 'Channel', name: 'Name',
  impressions: 'Impressions', clicks: 'Clicks', click_through_rate: 'CTR', cost_per_click: 'CPC',
  cost_per_thousand_impressions: 'CPM', platform_conversion_rate: 'Platform CVR', platform_revenue_per_conversion: 'Platform revenue / conversion',
  platform_conversions: 'Platform conversions', platform_revenue: 'Platform revenue', platform_roas: 'Platform ROAS',
  cost_per_platform_conversion: 'Cost / conversion', share_of_spend: 'Share of spend', ad_spend_difference: 'Spend change',
  value: 'Value', product_title: 'Product', variant_title: 'Variant', share_of_total: 'Share of total', value_difference: 'Change',
  value_change: 'Change %', refund_rate: 'Refund rate', ordered_units: 'Units ordered', refunded_units: 'Units refunded',
  refund_amount: 'Refunds', product_gross_profit: 'Gross profit', missing_cost_lines: 'Lines missing cost', zero_cost_lines: 'Lines at zero cost',
  units: 'Net units', share_of_net_revenue: 'Share of net revenue', mapped_coverage: 'Mapped-order coverage',
  country: 'Country', region: 'Region', orders: 'Orders', map_orders: 'Orders', order_name: 'Order', order_key: 'Order key', order_id: 'Order ID',
  processed_at: 'Processed (store time)', created_at: 'Created (store time)', order_type: 'Order type', payment_status: 'Payment status',
  is_valid: 'Valid', cart_units: 'Items', source_medium: 'Source / medium', sales_channel: 'Sales channel', source_system: 'Source system',
  customer_order_number: 'Customer order number', products: 'Products', shipping: 'Shipping', taxes: 'Taxes', total_revenue: 'Total revenue',
  discount_codes: 'Discount codes', ships_to: 'Ships to', utm_campaign: 'UTM campaign', cancelled_at: 'Cancelled (store time)',
  cancellation_reason: 'Cancellation reason', evidence_group: 'Evidence', evidence_source: 'Evidence source', source_priority: 'Rank',
  marketing_channel: 'Marketing channel', utm_source: 'Canonical source', utm_medium: 'Canonical medium', inference_method: 'Inference method',
  cohort: 'Cohort', month_age: 'Month', cohort_size: 'Customers', active_customers: 'Active customers',
  second_purchase_customers: 'Second purchases', retention_rate: 'Monthly retention', second_purchase_rate: 'Second-purchase rate',
  lifetime_revenue_per_customer: 'Revenue LTR', gross_profit_lifetime_value: 'Gross profit LTV', cohort_rate: 'Rate measure',
  cohort_value: 'Value measure', segment: 'Segment', customers: 'Customers',
  ...Object.fromEntries(MONTHS.flatMap(m => [[`rate_month_${m}`, `Month ${m}`], [`value_month_${m}`, `Month ${m}`]])),
  source_table: 'Source', latest_data_date: 'Latest published data date', fresh_within_14_days: 'Data in the last 14 days',
  table_description: 'Description', metric_label: 'Metric', metric_name: 'Canonical name', metric_category: 'Category',
  metric_unit: 'Unit', metric_description: 'Description', calculation: 'Calculation', source_model: 'Source', time_basis: 'Time basis',
  also_known_as: 'Also known as', column_name: 'Field', data_type: 'Type', value_format: 'Unit', column_description: 'Description',
  is_key_column: 'Key',
};

// Display units of the SQL's own outputs. An output a question maps to a catalog metric
// takes that metric's published value_format instead, and compare_<column> and
// compare2_<column> display like <column>; tests/formats.test.mjs requires every output
// to be one of these or a dimension, so a new column cannot ship unformatted.
export const outputFormats = {
  order_share: 'percent', visited_share: 'percent', creditable_share: 'percent',
  purchases: 'count', purchase_share: 'percent', revenue: 'currency', revenue_share: 'percent', modeled_purchases: 'count',
  attributable_revenue: 'currency', first_revenue: 'currency', linear_revenue: 'currency', last_revenue: 'currency', first_to_last_change: 'currency',
  first_conversions: 'number', linear_conversions: 'number', last_conversions: 'number', average_days: 'number',
  platform_revenue: 'currency', first_roas: 'ratio', linear_roas: 'ratio', last_roas: 'ratio', ad_count: 'count', can_differ: 'count',
  purchase_rows: 'count', purchase_revenue: 'currency', days_to_conversion: 'number', value_rank: 'number', value_count: 'count',
  first_weight:'number',last_weight:'number',linear_weight:'number',purchase_events:'count',lag_days:'count',platform_conversions:'number',
  starts:'count',active_ends:'count',passive_ends:'count',active_count:'count',
  active_losses: 'count',
  active_people: 'count',
  backlog_total: 'count',
  minimum_age: 'count',
  open_count: 'count',
  closed_count: 'count',
  closing_active: 'count',
  due_units: 'count',
  eligible_orders: 'count',
  eligible_people: 'count',
  ended: 'count',
  excluded_bundles: 'count',
  first_time_people: 'count',
  observed_sources: 'count', period_sources: 'count', recorded_count: 'count', observed_stores: 'count', store_count: 'count',
  observed_deliveries: 'count',
  observed_ships: 'count',
  opened_count: 'count',
  opening_active: 'count',
  passive_losses: 'count',
  people: 'count',
  period_passive: 'count',
  renewed_people: 'count',
  replied_count: 'count',
  responses: 'count',
  returning_people: 'count',
  settlements: 'count',
  charges: 'count',
  undated_closed: 'count',
  agent_handled: 'count',
  unknown_mrr_subscriptions: 'count',
  other_source_units: 'count',
  missing_days: 'count',
  single_message_pct: 'number',
  csat_response_rate: 'number',
  short_units: 'count',
  sold_units: 'count',
  subscriptions_cancelled_passive: 'count',
  cover_days: 'number',
  csat: 'number',
  channel_count: 'count',
  linear_credit:'number', credit_change:'number', assists:'count', switched:'count', returned:'count',
  multiple_channels:'count', same_day:'count', after_week:'count', measured:'count', survey_orders:'count', discount_orders:'count',
  first_credit: 'number',
  first_reply_hours: 'number',
  fulfill_hours: 'number', ship_hours: 'number', reply_hours: 'number',
  shipped_within_target_share: 'percent', replied_within_target_share: 'percent',
  last_credit: 'number',
  month_1: 'number',
  month_12: 'number',
  month_2: 'number',
  month_3: 'number',
  month_6: 'number',
  renewal_pct: 'number',
  resolution_hours: 'number',
  transit_hours: 'number',
  amount_due: 'currency',
  at_risk_mrr: 'currency',
  last_elapsed_month:'count', point_change:'number', campaign_count:'count', movement_spend:'currency', previous_rate:'percent',
  roas_difference:'number', linked_share:'percent', unlinked_spend:'currency',
  assigned_share:'percent', placeholder_share:'percent', oldest_hours:'count', known_units:'number', partial_orders:'count', unassigned_tickets:'count',
  volume_effect:'currency', value_effect:'currency',
  active_recovery_mrr: 'currency',
  collected: 'currency',
  monthly_run_rate: 'currency',
  value_per_person: 'currency',

  remaining_units: 'count', queue_records: 'count', share_of_orders_shown: 'percent',
  selected_count: 'count', prior_count: 'count', change_rate: 'percent', days_in_period: 'count', action_rank: 'count', period_starts: 'count', period_cancellations: 'count',
  subscriptions_active:'count', subscriptions_new:'count', subscriptions_cancelled:'count', available_units:'number', out_of_stock_positions:'count', eligible_positions:'count',older_positions:'count', undated_positions:'count',age_hours: 'number', tickets_received: 'count', attributed_orders: 'count', eligible_order_count: 'count',
  gross_revenue: 'currency', net_revenue: 'currency', new_revenue: 'currency', repeat_revenue: 'currency',
  net_revenue_per_summary_order: 'currency', net_revenue_per_order: 'currency', amount: 'currency', amount_difference: 'currency',
  gross: 'currency', net: 'currency', discounts: 'currency', refunds: 'currency', refund_amount: 'currency',
  demand_before_returns: 'currency', spend_per_order: 'currency', spend_per_session: 'currency', spend_share_of_revenue: 'percent',
  new_revenue_per_order: 'currency', repeat_revenue_per_order: 'currency', repeat_share_of_revenue: 'percent',
  product_gross_profit: 'currency', gross_profit_lifetime_value: 'currency', lifetime_revenue_per_customer: 'currency',
  net_revenue_difference: 'currency', units: 'count', summary_orders: 'count', new_orders: 'count', repeat_orders: 'count',
  days_with_rows: 'count', days: 'count', orders: 'count', map_orders: 'count', ordered_units: 'count', refunded_units: 'count', missing_cost_lines: 'count',
  zero_cost_lines: 'count', second_purchase_customers: 'count', active_customers: 'count', cohort_size: 'count', customers: 'count',
  second_purchase_rate: 'percent', retention_rate: 'percent', cohort_rate: 'percent', cohort_value: 'currency',
  rate: 'percent', value: 'number', month_age: 'number', position: 'identifier', period_position: 'identifier', day_index: 'number',
  net_revenue_change: 'percent', summary_orders_change: 'percent', ad_spend_change: 'percent', mer_change: 'percent',
  share_of_net_revenue: 'percent', total_spend:'currency', total_last:'number', listed_spend_share:'percent', listed_last_share:'percent', placement_count:'count', share_of_spend: 'percent', share_of_total: 'percent', value_difference: 'number',
  value_change: 'percent', refund_rate: 'percent', mapped_coverage: 'percent', cart_units: 'count',
  period_net_revenue: 'currency', period_summary_orders: 'count', period_ad_spend: 'currency', period_mer: 'ratio',
  ad_spend_difference: 'currency', cost_per_thousand_impressions: 'currency', platform_conversion_rate: 'percent',
  platform_revenue_per_conversion: 'currency', spend: 'currency', shown: 'count', clicked: 'count', converted: 'count', earned: 'currency',
  creatives: 'count', new_creatives: 'count', platform_roas_change: 'percent', ads: 'count',
  platform_rank: 'number', cohort_rank: 'number', cost_per_click: 'currency', customer_order_number: 'number',
  shipping: 'currency', taxes: 'currency', total_revenue: 'currency', source_priority: 'number',
  ...Object.fromEntries(MONTHS.flatMap(m => [[`rate_month_${m}`, 'percent'], [`value_month_${m}`, 'currency']])),
};
/** Outputs that are labels, dates or identifiers rather than measures. */
export const outputDimensions = [
  // Attribution health's per-touch and per-order flags (foundation/sql/include/mta_health_orders.sql).
  'visit_example', 'unmatched_visit', 'excluded_visit', 'landing_page', 'next_step', 'comparison', 'order_source', 'journey_last', 'last_channel', 'winner',
  'attributable_by', 'channel_touch', 'referrer', 'by_marketing_channel', 'by_ad', 'by_campaign', 'by_ad_group', 'by_landing_page',
  'by_email_sms', 'visited', 'reason_group', 'is_credited', 'unmatched', 'excluded', 'renewal', 'tracked',
  // Ad creatives' row number, 0 for what names no ad and 201 for the rest (foundation/sql/mta_ads.sql).
  'ad_row', 'shares_name',
  'dimension', 'dimension_value', 'distinct_values', 'first_value', 'last_value', 'touch_value', 'is_purchase', 'attributable', 'ad_id', 'ad_name', 'tactic', 'kept_value',
  'selection_last_index', 'comparison_last_index', 'latest', 'cutoff',
  'sm_order_key','opener','closer','journey_status','primary_channel','survey','discount','primary_label','discovery',
  'platform','campaign','creative','credit_scope','selected_display', 'prior_display', 'change_display', 'sm_channel', 'available', 'chosen', 'acquisition_channel', 'coverage', 'stock_sku','review','previous_month','period_presence','ranked_measure','can_compare','platform_key','comparable','running_sums','updates_through','synced_at','kept_channel','is_open_failure','is_upcoming','variant_label','is_agent_handled','sku','table_name','dataset_name','connector','reporting_today','is_valid','order_period','order_key','selected_dates','prior_dates','before_sales','oldest_stock_day','stock_timing','latest_stock_day','stock_status','sales_status','is_open','snapshot_date','observed_utc','paid_day','variant','subscriber_cohort_month',"signup_month","reason","product","cadence","currency","billing_type","billing_state","charge","due","failure","retry","seq","renewed","variant_key","next_due","team","first_reply","created_week","channel_rank","signup_day",'report_data', 'status_detail', 'connect_action', 'connector_url', 'shopify_admin_url', 'help_desk_url', 'subject', 'priority', 'assignee', 'age_band', 'fulfillment_status', 'location', 'snapshot_utc', 'created_utc', 'availability', 'order_day', 'is_order_sm_valid', 'measure_period', 'display_value', 'date', 'month', 'day', 'period', 'period_start', 'first_date', 'last_date', 'item', 'measure', 'label',
  'kind', 'mode', 'purchase_type', 'ad_platform', 'line', 'campaign_name', 'product_title', 'product_label', 'variant_title', 'product_key', 'product_id', 'variant_id', 'skus', 'cohort',
  'cohort_month', 'start_date', 'end_date', 'has_gaps', 'comparable', 'range_start', 'range_end', 'comparison_date', 'store_id', 'store_name', 'store_currency', 'brand_name', 'logo_url',
  'time_zone', 'latest_date', 'creative_id', 'creative_title', 'creative_body', 'call_to_action', 'ad_url', 'image_url', 'name',
  'asset_pinned_position', 'asset_performance_label', 'asset_status', 'asset_role', 'asset_text', 'video_url', 'destination_url', 'asset_video_id', 'asset_id',
  'creative_format', 'ad_creative_format', 'first_spend', 'launched', 'launch_week', 'creative_key',
  'breakdown_key', 'country', 'region', 'order_name', 'order_key', 'order_id', 'processed_at', 'created_at', 'cancelled_at',
  'channel', 'sales_channel', 'source_system', 'order_type', 'payment_status', 'is_valid', 'source_medium',
  'products', 'discount_codes', 'ships_to', 'utm_campaign', 'cancellation_reason', 'evidence_group', 'evidence_source',
  'marketing_channel', 'utm_source', 'utm_medium', 'inference_method', 'segment', 'period_start', 'source_table', 'latest_data_date',
  'fresh_within_14_days', 'table_description', 'metric_label', 'metric_name', 'metric_category', 'metric_unit', 'metric_description',
  'calculation', 'source_model', 'time_basis', 'also_known_as', 'column_name', 'data_type', 'value_format', 'column_description',
  'is_key_column', 'preset_id', 'preset', 'preset_question',
  ...new Set(presets.flatMap(p => Object.keys(p.set).map(id => `set_${id}`)))];

const layout = (key, row, col = 0, size_x = 24, size_y = 6, tab = null, clicks) =>
  ({key: `question:${key}`, row, col, size_x, size_y, tab, ...(clicks ? {clicks} : {})});
// Filters that only shape one section show on its card rather than in the dashboard's bar,
// as the App Starter puts section controls in their section's header. Scope filters (Date,
// Store, Channel, the comparisons, Ad platform, names) stay in the bar.
const withFilters = (card, ...filters) => ({...card, filters});
// A click that opens another dashboard can carry this dashboard's current filter values.
const current = (...ids) => Object.fromEntries(ids.map(id => [id, {parameter: id}]));
// A Start here card: selecting a preset opens its dashboard with the preset's filter values.
// `opens` leaves the card out when that dashboard is (src/foundation.mjs).
const start = (key, row, col, size_y) => {
  const entry = startEntry(key);
  return {...layout(key, row, col, 12, size_y, null, [{column: 'preset', dashboard: entry.dashboard,
    set: Object.fromEntries(presetFilters(entry).map(id => [id, `set_${id}`]))}]), opens: entry.dashboard};
};

/**
 * The dashboards. Each is installed on its own and as tabs of the combined foundation
 * dashboard, in this order, except a `combined: false` one, installed only on its own.
 * A dashboard whose questions are unavailable is skipped
 * without hiding the others. `label` names its tab in the combined dashboard when it
 * has no tabs of its own. A card's `clicks` make a column clickable: it sets dashboard
 * filters from the clicked row, or from this dashboard's own filters (`current`), on this
 * dashboard or on the one `dashboard` names (which must come earlier in this list).
 * `withFilters` shows a card's own section filters on it; a filter cards on other tabs also
 * read stays in the bar (src/foundation.mjs). A `several` dashboard compares stores and is
 * left out of a warehouse with one store, which also shows no Store filter.
 */
function baseDashboards() {
  return [
    {key: 'dashboard:live', label: 'Today (Live)', name: 'SourceMedium Today (Live)',
      description: 'Live · provisional. Store-local today, each figure against the same part of the comparison day. Sales channel narrows sales, sessions and ads. Stores stay separate. Set refresh to one minute while viewing.',
      // Each lead figure beside its pacing, as the App Starter and the iPhone app lead, then every
      // metric by section, then availability. Without single-store number cards, each pacing chart
      // spans the full 24 columns from col 0 (see dashboards()).
      tabs: [], cards: [layout('live_headline', 0, 0, 7, 7), layout('live_pacing', 0, 7, 17, 7),
        layout('live_headline_orders', 7, 0, 7, 7), layout('live_pacing_orders', 7, 7, 17, 7),
        layout('live_orders', 14, 0, 12, 9), layout('live_ads', 14, 12, 12, 9),
        layout('live_sessions', 23, 0, 12, 5), layout('live_status', 23, 12, 12, 5)]},
    {key: 'dashboard:summary', name: 'SourceMedium executive summary',
      description: 'Summary-system KPIs, every sales channel by default, against Compare with and Second comparison. Use one reporting currency and consistent calendars. Shared SQL snippets and visual-builder metrics use the same catalog definitions.',
      tabs: ['Overview', 'Business review'], cards: [
        // Put the trend next to its current total. Give the dates and driver amounts a full row.
        layout('kpis', 0, 0, 7, 7, 0), withFilters(layout('trend', 0, 7, 17, 7, 0), 'trend_values'),
        layout('comparison', 7, 0, 24, 6, 0),
        layout('contributions', 13, 0, 12, 6, 0), layout('revenue_changes', 13, 12, 12, 6, 0),
        layout('kpi_orders', 19, 0, 8, 6, 0), layout('kpi_spend', 19, 8, 8, 6, 0), layout('kpi_mer', 19, 16, 8, 6, 0),
        layout('trend_orders', 25, 0, 8, 6, 0), layout('trend_spend', 25, 8, 8, 6, 0), layout('trend_mer', 25, 16, 8, 6, 0),
        layout('kpi_order_value', 31, 0, 12, 8, 0), layout('kpi_sessions', 31, 12, 12, 8, 0),
        layout('trend_order_value', 39, 0, 12, 6, 0), layout('trend_sessions', 39, 12, 12, 6, 0),
        layout('comparison_measures', 45, 0, 24, 12, 0),
        layout('deductions', 0, 0, 10, 7, 1), layout('purchase_mix', 0, 10, 14, 7, 1),
        withFilters(layout('business', 7, 0, 24, 9, 1), 'grain'),
        layout('store_context', 16, 0, 24, 4, 1)]},
    // The commerce dashboards follow the summary, so their tabs show without scrolling the tab bar.
    {key: 'dashboard:subscriptions', label: 'Subscriptions', name: 'SourceMedium subscriptions',
      description: 'Daily subscription health.',
      tabs: [], cards: [
        layout('opening_active', 0, 0, 12, 3), layout('closing_active', 0, 12, 12, 3),
        layout('subscriptions', 3, 0, 12, 7), layout('subscription_flows', 3, 12, 12, 7),
        layout('subscription_period_comparison', 10, 0, 24, 6),
        layout('subscriber_movement', 16, 0, 24, 7), layout('subscriber_cohorts', 23, 0, 24, 6),
        // Lists are at least six rows high, so their largest rows show without scrolling the card.
        layout('first_renewal', 29, 0, 12, 6), layout('cohort_value', 29, 12, 12, 6),
        layout('cancel_reasons', 35, 0, 24, 8), layout('mrr_exposure', 43, 0, 24, 6), layout('collections', 49, 0, 24, 6),
        layout('billing_totals', 55, 0, 24, 5), layout('billing_queue', 60, 0, 24, 8), layout('subscription_list', 68, 0, 24, 9)]},
    {key: 'dashboard:fulfillment', label: 'Fulfillment', name: 'SourceMedium fulfillment',
      description: 'Outstanding Shopify orders and remaining units from the latest published fulfillment records.',
      // The headline cards are wide enough for their names and "28 Oct 08:00".
      tabs: [], cards: [layout('fulfillment_age_total',0,0,8,3), layout('shopify_updates',3,0,8,5), layout('fulfillment_summary',0,8,16,3),layout('fulfillment_age',3,8,16,5, null, [{column:'age_band',set:{waiting:'age_band'}}]),
        withFilters(layout('fulfillment',8,0,24,8), 'fulfillment_search', 'fulfillment_status', 'waiting'),
        layout('shipping_speed_trend',16,0,24,6), layout('shipping_speed',22,0,24,6), layout('fulfillment_history',28,0,24,6)]},
    {key: 'dashboard:inventory', label: 'Inventory', name: 'SourceMedium inventory',
      description: 'Lowest available stock by item and location.',
      tabs: [], cards: [
        // Start with the dated shortfalls. The store KPIs lead when renewals aren't available.
        layout('renewal_stock', 0, 0, 24, 9, null, [{column:'sku',set:{inventory_sku:'sku'}}]),
        layout('stockouts', 9, 0, 4, 4), layout('stock_observed', 9, 12, 12, 4),
        layout('inventory_totals', 9, 4, 4, 4), layout('stock_positions', 9, 8, 4, 4),
        withFilters(layout('inventory', 13, 0, 24, 8, null, [{column: 'sku', set: {inventory_sku: 'sku'}},
          {column: 'inventory_location_name', set: {inventory_location: 'inventory_location_name'}}]),
        'stock_search', 'inventory_location', 'inventory_sku'),
        layout('stock_cover',21,0,24,7), layout('inventory_locations',28,0,24,6)]},
    {key: 'dashboard:customer_service', label: 'Customer service', name: 'SourceMedium customer service',
      description: 'Current open tickets, oldest first.',
      tabs: [], cards: [layout('service_age_total', 0, 0, 9, 4), layout('support_summary', 0, 9, 15, 4), layout('service_age', 4, 0, 24, 5, null, [{column:'age_band',set:{ticket_waiting:'age_band'}}]),
        withFilters(layout('customer_service',9,0,24,7, null, [{column: 'priority', set: {ticket_priority: 'priority'}},
          {column: 'team', set: {ticket_team: 'team'}}, {column: 'channel', set: {ticket_channel: 'channel'}}]),
        'ticket_search', 'ticket_priority', 'ticket_team', 'ticket_channel', 'ticket_waiting'),
        layout('ticket_arrivals',16,0,12,6), layout('closed_tickets',16,12,12,6), layout('support_history',22,0,24,6),
        layout('undated_closures',28,0,6,6), layout('service_quality',28,6,18,6), layout('first_reply',34,0,24,5)]},
    {key: 'dashboard:attribution', label: 'Attribution', name: 'SourceMedium attribution',
      description: 'Order assignments and purchase journey credits have separate populations. Never add them to platform claims or interpret them as incremental sales.',
      tabs: [], cards: [
        layout('eligible_order_total',0,0,8,4), layout('assignment_summary',0,8,16,4),
        layout('attribution',4,0,24,10),
        layout('journey_health',14,0,24,5),
        layout('channel_roles',19,0,24,5,null,[{column:'channel',set:{journey_channel:'channel'}}]),
        withFilters(layout('journey_paths',24,0,24,6),'journey_channel'),
        layout('journey_evidence',30,0,24,6,null,[{column:'primary_label', set:{journey_example:'order_key'}}]),
        withFilters(layout('journey_order',36,0,24,4),'journey_example'),
        layout('model_comparison',40,0,24,5),
        withFilters(layout('paid_attribution',45,0,24,5),'ad_platform','campaign','campaign_id','ad_set','ad')]},
    {key: 'dashboard:mta', label: 'Multi-touch attribution', name: 'SourceMedium multi-touch attribution',
      description: 'Health and models use valid Online DTC orders by processed date. Choose Recurring to isolate recurring orders. This includes renewals automatically. Ad creatives use touch dates and ignore order filters. MTA credit is not the order-level attribution on the Attribution dashboard, a platform claim or incremental sales.',
      tabs: ['Attribution health', 'Model analysis', 'Ad creatives'], cards: [
        // Each fixed list is tall enough to show every row: nine measures, seven reasons, five comparison groups.
        layout('mta_health', 0, 0, 24, 10, 0), layout('mta_reasons', 10, 0, 24, 8, 0), layout('mta_sources', 18, 0, 24, 5, 0),
        layout('mta_compare', 23, 0, 24, 7, 0), layout('mta_examples', 30, 0, 24, 8, 0),
        layout('mta_model_totals', 0, 0, 12, 3, 1), layout('mta_attributable_revenue', 0, 12, 12, 3, 1),
        layout('mta_models_chart', 3, 0, 24, 8, 1), layout('mta_models', 11, 0, 24, 8, 1), layout('mta_depth', 19, 0, 24, 7, 1),
        withFilters(layout('mta_ads', 0, 0, 24, 10, 2), 'ad_platform', 'campaign', 'ad', 'ad_id', 'campaign_tactic'),
        layout('mta_days', 26, 0, 24, 8, 1)]},
    {key: 'dashboard:performance', label: 'Performance tables', name: 'SourceMedium performance tables',
      description: 'Summary and platform measures by Day, Week or Month (Period), with the selected period total first.',
      tabs: [], cards: [layout('business_revenue', 0, 0, 24, 9), layout('business_efficiency', 9, 0, 24, 9),
        layout('business_purchases', 18, 0, 24, 9), layout('platform_periods', 27, 0, 24, 9)]},
    {key: 'dashboard:stores', label: 'All stores', name: 'SourceMedium all stores', several: true,
      description: 'Each store on its own row for the selected dates and channel. No cross-store totals: compare stores that share a currency.',
      tabs: [], cards: [layout('stores', 0, 0, 24, 6, null, [{column: 'store_name', dashboard: 'dashboard:summary',
        set: {store: 'store_id', ...current('date', 'channel', 'compare', 'compare2')}}])]},
    {key: 'dashboard:paid', label: 'Paid marketing', name: 'SourceMedium paid marketing',
      description: 'Platform-attributed economics by advertising platform (source_system), across all sales channels. Ad platform starts clear.',
      tabs: [], cards: [layout('paid_movement', 0, 0, 10, 8), layout('paid_campaign', 0, 10, 14, 8, null,
          [{column: 'campaign_name', set: {campaign_id: 'ad_campaign_id', ad_platform: 'source_system'}}]),
        layout('paid_channel', 8, 0, 24, 6), withFilters(layout('paid_trend', 14, 0, 24, 8), 'grain', 'paid_metric'),
        withFilters(layout('paid_breakdown_chart', 22, 0, 12, 8), 'breakdown'),
        layout('paid_breakdown', 22, 12, 12, 8)]},
    {key: 'dashboard:creatives', label: 'Creatives', name: 'SourceMedium creatives',
      description: 'Creative spend, formats and launches against Compare with, then each creative. Spend counts ads with a creative ID across all sales channels; results are platform-reported. Ad platform starts clear. Select a format to filter the tab by it.',
      tabs: [], cards: [
        layout('creative_formats', 0, 0, 14, 6, null, [{column: 'creative_format', set: {creative_format: 'creative_format'}}]),
        layout('creative_roas', 0, 14, 10, 6),
        layout('creative_coverage', 6, 0, 17, 6), layout('creative_totals', 6, 17, 7, 6),
        withFilters(layout('creatives', 12, 0, 24, 12, null, [{column: 'creative_title', set: {asset_creative: 'creative_key'}}]), 'creative_sort', 'min_spend', 'min_conversions'),
        layout('creative_launches', 24, 0, 13, 6), layout('creative_count', 24, 13, 6, 6), layout('creative_new', 24, 19, 5, 6),
        withFilters(layout('creative_assets', 30, 0, 24, 12), 'asset_role', 'asset_creative')]},
    {key: 'dashboard:product', label: 'Products', name: 'SourceMedium products',
      description: 'Order-processed-date basis, valid orders: product totals, the top ten products or variants against Compare with, and the first 200 to search, with refund rates and cost coverage.',
      tabs: [], cards: [layout('product_totals', 0, 0, 12, 8), layout('product_units', 0, 12, 12, 8),
        withFilters(layout('product', 8, 0, 24, 10), 'product_group', 'product_ranking', 'product_rank'),
        withFilters(layout('product_explorer', 18, 0, 24, 12), 'product_search')]},
    {key: 'dashboard:retention', label: 'Retention', name: 'SourceMedium retention',
      description: 'Cohort curves and matrices at an explicit completed-month cutoff, optionally for one acquisition segment. Keep store/channel/cohort identities separate.',
      tabs: [], cards: [withFilters(layout('retention_month_one', 0, 0, 24, 9), 'cohort_age'), withFilters(layout('retention_curve', 9, 0, 12, 7), 'cohorts'),
        layout('retention_value_curve', 9, 12, 12, 7),
        layout('retention_matrix', 16, 0, 24, 8), layout('retention_value_matrix', 24, 0, 24, 8),
        layout('retention_channels', 32, 0, 10, 5), layout('retention_segments', 32, 10, 14, 5, null, [{column: 'segment', set: {segment: 'segment'}}])]},
    {key: 'dashboard:geography', label: 'Geography', name: 'SourceMedium geography',
      description: 'Valid orders by shipping destination and processed date. Select a country, then a region, to scope the totals, trend and orders. Select one store before comparing money.',
      tabs: [], cards: [layout('geography_totals', 0, 0, 8, 6), layout('geography_orders_total', 0, 8, 8, 6), layout('geography_coverage', 0, 16, 8, 6),
        layout('geography_map', 6, 0, 24, 8), layout('geography', 14, 0, 12, 9, null, [{column: 'country', set: {country: 'country'}}]),
        layout('geography_regions', 14, 12, 12, 9, null, [{column: 'region', set: {country: 'country', region: 'region'}}]),
        layout('geography_trend', 23, 0, 12, 6), layout('geography_order_trend', 23, 12, 12, 6), layout('geography_states', 29, 0, 24, 8)]},
    {key: 'dashboard:orders', label: 'Orders', name: 'SourceMedium orders',
      description: 'The most recently processed orders in the selection, valid ones unless Order population is All orders. Select an order to see its details and attribution evidence.',
      tabs: [], cards: [withFilters(layout('orders', 0, 0, 24, 12, null, [{column: 'order_name', set: {order: 'order_key'}}]),
        'population', 'order_search'),
        withFilters(layout('order_detail', 12, 0, 12, 7), 'order'), layout('order_attribution', 12, 12, 12, 7)]},
    {key: 'dashboard:data', label: 'Data', name: 'SourceMedium data',
      description: 'Published source freshness, metric definitions and fields. Pipeline freshness, period completeness and quality checks are not published.',
      tabs: [], cards: [layout('module_availability', 0, 0, 24, 8), layout('data_health', 8, 0, 24, 5), withFilters(layout('metric_catalog', 13, 0, 24, 10), 'metric_search'),
        withFilters(layout('field_dictionary', 23, 0, 24, 12), 'source_table', 'field_search')]},
    // Listed last because it opens every dashboard above. It is not a tab of the combined
    // dashboard, whose public link (the public demo) cannot follow its links.
    {key: 'dashboard:start', name: 'SourceMedium start here', combined: false,
      description: 'Common questions, each opening its dashboard with the filters set. A question whose dashboard is unavailable is left out.',
      // Each row of cards is as tall as its longest list: a title, the column headings, its presets.
      tabs: [], cards: [start('start_summary', 0, 0, 5), start('start_performance', 0, 12, 5), start('start_paid', 5, 0, 4),
        start('start_creatives', 5, 12, 4), start('start_product', 9, 0, 5), start('start_retention', 9, 12, 5),
        start('start_geography', 14, 0, 4), start('start_stores', 14, 12, 4),
        start('start_subscriptions', 18, 0, 4), start('start_inventory', 18, 12, 4),
        start('start_fulfillment', 22, 0, 4), start('start_customer_service', 22, 12, 4), start('start_attribution', 26, 0, 4)]},
  ];
}

// Use each report's declared dependencies for its store coverage and connector actions. Each
// tab's card lists every table its questions read, published or not, from the dataset the data
// dictionary documents it in; the Data dashboard's card lists every table any dashboard reads.
const reportLayouts = baseDashboards();
const availability = questions.find(question => question.key === 'module_availability');
const reportInputs = new Map(questions.filter(question => !question.literal && !question.metadata && !question.live)
  .flatMap(question => [question, ...(question.variants || [])].map(card => ['question:' + card.key, question])));
export const experimentalTables = new Set(questions.filter(question => question.experimental).map(question => question.table));
const quoted = text => "'" + text.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";
// Lists each table with the dataset the dictionary documents it in, plus any columns `extra` adds.
const expectedTables = (tables, extra = () => '') => 'WITH expected AS (SELECT * FROM UNNEST([\n' + tables.map(name =>
  `  STRUCT(${quoted(name)} AS table_name, ${experimentalTables.has(name) ? quoted('EXPERIMENTAL.' + name) : "'DATASET'"} AS dataset_name${extra(name)})`)
  .join(',\n') + '\n]))';
function coverageSql(tables) {
  return expectedTables(tables, name => {
    if (!SOURCES[name]) throw new Error(`${name} has no SOURCES entry.`);
    const [label, connector] = SOURCES[name];
    return `, ${quoted(label)} AS report_data, ${quoted(connector)} AS connector`;
  }) + ',\n-- @include module_coverage\n-- @include coverage_actions';
}
const tablesOf = inputs => [...new Set(inputs.flatMap(question => [question.table, ...Object.keys(question.requires || {})]))];
const reportTables = tablesOf(reportLayouts.flatMap(report => report.cards).map(card => reportInputs.get(card.key)).filter(Boolean));
availability.sql = coverageSql(reportTables);
questions.find(question => question.key === 'data_health').sql = expectedTables(reportTables) + '\n-- @include source_health';
for (const report of reportLayouts) {
  if (report.key === "dashboard:live") continue;
  const coverageCards = [];
  const tabs = report.tabs.length ? report.tabs.map((label, index) => ({label, tab: index})) : [{label: report.label, tab: null}];
  for (const {label, tab} of tabs) {
    const placements = report.cards.filter(card => card.tab === tab);
    const inputs = placements.map(card => reportInputs.get(card.key)).filter(Boolean);
    if (!inputs.length) continue;
    const coverageTables = tablesOf(inputs);
    const key = report.key.split(':')[1] + (tab === null ? '' : '_tab_' + tab) + '_source_coverage';
    questions.push({...availability, key, name: label + ' data availability', coverageTables, several: report.several,
      sql: coverageSql(coverageTables)});
    const height = Math.min(9, 3 + coverageTables.length);
    const lastRow = Math.max(...placements.map(card => card.row + card.size_y));
    coverageCards.push({...layout(key, lastRow, 0, 24, height, tab), coverageOnly: true});
    for (const card of placements) {
      if (reportInputs.get(card.key)?.hideWhenEmpty) card.hideWhenEmpty = true;
    }
  }
  report.cards.push(...coverageCards);
}

// Add navigation after unavailable reports and empty tabs have been removed.
// Reserve room for the masking note in the public demo only.
export function withAdminLink(cards, adminUrl, publicDemo = false) {
  const maskedTabs = new Set(publicDemo
    ? cards.filter(card => reportInputs.get(card.key)?.table === SUMMARY).map(card => card.tab)
    : []);
  const note = '  ·  DemoCo scales summary order counts for privacy. Individual orders won’t add up to these totals.';
  const height = tab => maskedTabs.has(tab) ? 2 : 1;
  const tabs = [...new Set(cards.map(card => card.tab))];
  const links = tabs.map(tab => ({tab, card_id: null, row: 0, col: 0, size_x: 24, size_y: height(tab),
    visualization_settings: {virtual_card: {display: 'text', visualization_settings: {}},
      'dashcard.background': false, 'text.align_vertical': 'middle',
      text: `**[Open SourceMedium Admin ↗](${adminUrl})**${maskedTabs.has(tab) ? note : ''}`}}));
  return [...links, ...cards.map(card => ({...card, row: card.row + height(card.tab)}))];
}

export function dashboards(options) {
  if (!options || options.store || options.singleStore) return reportLayouts;
  return reportLayouts.map(report => report.key !== 'dashboard:live' ? report : {
    ...report,
    cards: report.cards.map(card =>
      card.key === 'question:live_pacing' || card.key === 'question:live_pacing_orders'
        ? {...card, col: 0, size_x: 24}
        : card),
  });
}

/** The combined dashboard: every available dashboard above, one tab each. */
export const combinedDashboard = {key: 'dashboard:foundation', name: 'SourceMedium foundation dashboard',
  description: 'Revenue, performance tables, stores, marketing, creatives, products, retention, geography, orders and data in one dashboard. Sales Channel, Ad platform and cohort As-of month apply only to their mapped tabs. Use one reporting currency and the published source calendars.'};
