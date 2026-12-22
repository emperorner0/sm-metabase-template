// Every filter the foundation uses, in the order dashboards show them. A question consumes the
// filters its SQL names as {{id}}, and a dashboard shows the filters its cards consume (all but
// `dashboard: false` ones), so the SQL is the one place that decides what filters what.
//
// `column` requires a synced column on the question's source table (`date` uses the
// question's own date column); `field` names a DATE column of another table instead, and
// `alias` the column of the SQL the filter applies to. `variable` makes the tag a scalar value
// the SQL reads; otherwise the column is a Metabase field filter. A Metabase filter is
// navigation, not a permission boundary.
import {VALID_SALES_CHANNELS, CHANNEL_NAMES, SUMMARY} from '../foundation/questions.mjs';
import {liveReaders} from '../foundation/live.mjs';

const choice = (values, fallback) => ({type: 'string/=', sectionId: 'string', required: true, default: [fallback],
  isMultiSelect: false, values_query_type: 'list', values_source_type: 'static-list', values_source_config: {values}});
const text = {type: 'string/=', sectionId: 'string', isMultiSelect: false};
// An optional choice: clear unless one of `values` ([value, label] pairs) is selected.
const list = values => ({...text, values_query_type: 'list', values_source_type: 'static-list', values_source_config: {values}});
// The open-record age bands foundation/sql/include/age_band.sql names, youngest first.
export const AGE_BANDS = ['Under 1 day', '1–2 days', '2–3 days', '3–7 days', '7–30 days', '30–90 days', '90+ days', 'Age unknown'];
const waiting = list(AGE_BANDS.map(band => [band, band]));
// Last year, the Second comparison's default, matches the weekday for one day and the
// calendar otherwise (foundation/sql/include/periods.sql); the next two are explicit.
const comparisons = [['previous', 'Previous period'], ['last_year', 'Last year'], ['year', 'Same period last year'],
  ['weekday', 'Same weekdays last year'], ['off', 'Off']];

function registry({store, asOf}) {
  return [
    {id: 'date', name: 'Date', column: 'date', type: 'date/all-options', default: 'past28days', required: true},
    // Today in Metabase's report time zone, which hosted installs set to the reporting store's and
    // the plan recommends otherwise (src/snapshot.mjs). The period questions read it instead of
    // CURRENT_DATE: BigQuery never caches a query that reads the clock
    // (foundation/sql/include/reporting_today.sql). No dashboard shows it, so a dashboard card
    // takes its default, Today; a question opened on its own shows it and can take another day.
    {id: 'today', name: 'Today', field: {table: SUMMARY, column: 'date'}, alias: 'today_calendar.date',
      type: 'date/relative', default: 'thisday', required: true, dashboard: false},
    // No month: cohorts run through the latest completed month (foundation/sql/include/as_of.sql).
    // --as-of-month pins one.
    {id: 'as_of_month', name: 'As-of month', variable: 'date', type: 'date/single', ...(asOf ? {default: asOf, required: true} : {})},
    // sm_channel is the sales channel in every report. In the ad report, source_system is
    // the advertising platform that delivered the ad.
    // No default: every sales channel, as in the App Starter and SourceMedium's AI tools.
    // Summary order measures still count only the valid sales channels.
    {id: 'channel', name: 'Channel', column: 'sm_channel', type: 'string/='},
    {id:'journey_cohort', name:'Online purchase cohort', variable:'text', ...choice(['First purchase','Repeat other','Repeat recurring','Unknown','All online'].map(value=>[value,value]),'First purchase')},
    {id:'journey_example',name:'Example order',variable:'text',...text},
    {id:'journey_channel',name:'Path endpoint',variable:'text',...text},
    {id: 'ad_platform', name: 'Ad platform', column: 'source_system', type: 'string/='},
    // --store permits mixed-currency warehouses, so both dashboards and standalone
    // questions must take exactly one store. A field filter can accept several values.
    {id: 'store', name: 'Store', column: 'sm_store_id', type: 'string/=',
      ...(store ? {variable: 'text', ...text, required: true, default: [store]} : {})},
    {id: 'live_channel', name: 'Live sales channel', variable: 'text', ...choice([['all', 'All sales channels'], ...liveReaders.policy.valid_sales_channels.map(c => [c, c])], 'all')},
    {id: 'live_compare', name: 'Live comparison', variable: 'text', ...choice([['last_week', 'Same weekday last week'], ['yesterday', 'Yesterday']], 'last_week')},
    {id: 'compare', name: 'Compare with', variable: 'text', ...choice(comparisons, 'previous')},
    {id: 'compare2', name: 'Second comparison', variable: 'text', ...choice(comparisons, 'last_year')},
    {id: 'grain', name: 'Period', variable: 'text', ...choice([['day', 'Day'], ['week', 'Week'], ['month', 'Month']], 'day')},
    {id: 'trend_values', name: 'Trend values', variable: 'text', ...choice([['daily', 'Daily values'], ['cumulative', 'Cumulative values']], 'daily')},
    {id: 'campaign', name: 'Campaign name', column: 'ad_campaign_name', type: 'string/contains'},
    // The campaign a click selects, exactly; Campaign name stays a search.
    {id: 'campaign_id', name: 'Campaign ID', column: 'ad_campaign_id', type: 'string/='},
    {id: 'ad_set', name: 'Ad set name', column: 'ad_group_name', type: 'string/contains'},
    {id: 'ad', name: 'Ad name', column: 'ad_name', type: 'string/contains'},
    {id: 'ad_id', name: 'Ad ID', column: 'ad_id', type: 'string/='},
    {id: 'campaign_tactic', name: 'Campaign tactic', column: 'ad_campaign_tactic', type: 'string/='},
    // Multi-touch attribution: the published journey dimension every MTA question reads, and the
    // journeys it keeps (foundation/sql/include/mta_journeys.sql).
    {id: 'mta_dimension', name: 'Model dimension', variable: 'text', ...choice([['marketing_channel', 'Marketing channel'], ['ad', 'Ad'],
      ['campaign', 'Campaign'], ['ad_group', 'Ad group'], ['landing_page', 'Landing page'], ['email_sms', 'Email/SMS']], 'marketing_channel')},
    {id: 'mta_min_values', name: 'Minimum distinct values', variable: 'number', type: 'number/=', sectionId: 'number', required: true, default: [1]},
    {id: 'mta_first_value', name: 'First-touch value', variable: 'text', ...text},
    {id: 'mta_last_value', name: 'Last-touch value', variable: 'text', ...text},
    // Health and model analysis share their order population
    // (foundation/sql/include/mta_order_scope.sql).
    {id: 'mta_renewals', name: 'Subscription renewals', variable: 'text', ...choice([['exclude', 'Exclude renewals'], ['include', 'Include renewals']], 'exclude')},
    {id: 'mta_purchase', name: 'Purchase', variable: 'text', ...list([['first', 'First'], ['repeat', 'Repeat']])},
    {id: 'mta_subscription', name: 'Subscription type', variable: 'text', ...list([['first', 'First subscription'], ['recurring', 'Recurring (includes renewals)'], ['once', 'One-time']])},
    {id: 'mta_cart', name: 'Cart', variable: 'text', ...list([['mixed', 'Subscription & one-time']])},
    {id: 'mta_response', name: 'Survey response', variable: 'text', ...list([['present', 'Answered'], ['missing', 'No response']])},
    {id: 'mta_survey', name: 'Zero-party attribution contains', variable: 'text', ...text},
    {id: 'mta_referrer', name: 'Referral domain contains', variable: 'text', ...text},
    {id: 'mta_landing', name: 'Order landing page contains', variable: 'text', ...text},
    ...[['mta_none', '(none) / (none)'], ['mta_direct', '(direct) / (none)'], ['mta_unset', 'Campaign (not set)']]
      .map(([id, name]) => ({id, name, variable: 'text', ...list([['exclude', 'Exclude'], ['only', 'Only']])})),
    // The format's display name (foundation/sql/include/creative_format_filter.sql), so the
    // formats table's (none) row, a format a platform left blank, filters like any other.
    {id: 'asset_role', name: 'Asset type', column: 'asset_role', type: 'string/='},
    {id: 'asset_creative', name: 'Platform / creative ID', variable: 'text', ...text},
    {id: 'creative_format', name: 'Creative format', variable: 'text', ...text},
    {id: 'paid_metric', name: 'Trend measure', variable: 'text', ...choice([['spend', 'Spend'], ['impressions', 'Impressions'],
      ['clicks', 'Clicks'], ['conversions', 'Platform conversions'], ['revenue', 'Platform revenue'], ['roas', 'Platform ROAS'],
      ['cost_per_conversion', 'Cost / conversion']], 'spend')},
    {id: 'breakdown', name: 'Break down spend by', variable: 'text', ...choice([['platform', 'Ad platform'], ['campaign', 'Campaign'],
      ['campaign_type', 'Campaign type'], ['campaign_tactic', 'Campaign tactic']], 'platform')},
    {id: 'min_spend', name: 'Minimum spend', variable: 'number', type: 'number/=', sectionId: 'number', required: true, default: [0]},
    {id: 'min_conversions', name: 'Minimum conversions', variable: 'number', type: 'number/=', sectionId: 'number', required: true, default: [0]},
    {id: 'creative_sort', name: 'Sort creatives by', variable: 'text', ...choice([['spend', 'Most spend'], ['impressions', 'Most impressions'],
      ['clicks', 'Most clicks'], ['conversions', 'Most conversions'], ['ctr', 'Highest CTR'], ['revenue', 'Most platform revenue'],
      ['roas', 'Highest platform ROAS'], ['cost_per_conversion', 'Lowest cost / conversion'], ['newest', 'Newest first spend']], 'spend')},
    {id: 'product_group', name: 'Group by', variable: 'text', ...choice([['product', 'Product'], ['variant', 'Variant']], 'product')},
    {id: 'product_rank', name: 'Rank by', variable: 'text', ...choice([['net_revenue', 'Net revenue'], ['units', 'Net units'],
      ['gross_profit', 'Product gross profit'], ['refunds', 'Refund amount'], ['refunded_units', 'Refunded units']], 'net_revenue')},
    {id: 'product_ranking', name: 'Ranking', variable: 'text', ...choice([['largest', 'Largest value'], ['gainers', 'Period gainers'],
      ['decliners', 'Period decliners'], ['current','Selected period only'], ['prior','Comparison only']], 'largest')},
    {id: 'product_search', name: 'Find a product', variable: 'text', ...text},
    {id: 'acquisition', name: 'Segment cohorts by', variable: 'text', ...choice([['no_filters', 'All acquisition orders'],
      ['order_type_(sub_vs._one_time)', 'First-order type'], ['discount_code', 'Discount code'], ['source/medium', 'Source / medium'],
      ['campaign', 'Campaign'], ['zero_party_attribution', 'Survey attribution']], 'no_filters')},
    {id: 'segment', name: 'Acquisition segment', variable: 'text', ...text},
    // Cohorts read one acquisition sales channel, never the shared Channel: clear, the first
    // valid channel the scoped stores have cohorts for (foundation/sql/include/acquisition.sql).
    {id: 'acquisition_channel', name: 'Acquisition sales channel', variable: 'text',
      ...list(VALID_SALES_CHANNELS.filter(c => !["retail","wholesale","tiktok_shop"].includes(c)).map(c => [c, CHANNEL_NAMES[c]]))},
    {id: 'cohort_age', name: 'Compare at age', variable: 'text', ...choice([['1', 'Month 1'], ['3', 'Month 3'], ['6', 'Month 6'], ['9', 'Month 9']], '1')},
    {id: 'cohorts', name: 'Chart cohorts', variable: 'text', ...choice([['latest', 'Latest 6'], ['earliest', 'Earliest 6']], 'latest')},
    {id: 'rate', name: 'Rate measure', variable: 'text', ...choice([['retention', 'Monthly retention'],
      ['second_purchase', 'Purchased a second time']], 'retention')},
    {id: 'value', name: 'Value measure', variable: 'text', ...choice([['ltv', 'Gross profit LTV'], ['ltr', 'Revenue LTR']], 'ltv')},
    {id: 'country', name: 'Shipping country', variable: 'text', ...text},
    {id: 'region', name: 'Shipping region', variable: 'text', ...text},
    {id: 'population', name: 'Order population', variable: 'text', ...choice([['all', 'All orders'], ['valid', 'Valid orders']], 'valid')},
    {id: 'order_search', name: 'Find an order', variable: 'text', ...text},
    {id: 'order', name: 'Order', variable: 'text', ...text},
    // The worklists' own filters, shown on their lists. Each narrows every open record before a
    // list keeps its 100, and each matches a name the list shows, so selecting a priority,
    // team, channel, location or SKU in the list sets its filter.
    {id: 'fulfillment_search', name: 'Find an open order', variable: 'text', ...text},
    {id: 'fulfillment_status', name: 'Fulfillment status', variable: 'text',
      ...list([['Unfulfilled', 'Unfulfilled'], ['Partially fulfilled', 'Partially fulfilled']])},
    {id: 'waiting', name: 'Waiting', variable: 'text', ...waiting},
    {id: 'ticket_waiting', name: 'Ticket age', variable: 'text', ...waiting},
    {id: 'ticket_search', name: 'Find a ticket', variable: 'text', ...text},
    {id: 'ticket_priority', name: 'Priority', variable: 'text', ...text},
    {id: 'ticket_team', name: 'Team', variable: 'text', ...text},
    {id: 'ticket_channel', name: 'Ticket channel', variable: 'text', ...text},
    {id: 'stock_search', name: 'Find stock', variable: 'text', ...text},
    {id: 'inventory_location', name: 'Location', variable: 'text', ...text},
    {id: 'inventory_sku', name: 'SKU', variable: 'text', ...text},
    {id: 'metric_search', name: 'Search metrics', variable: 'text', ...text},
    {id: 'source_table', name: 'Published source', variable: 'text', ...choice([['rpt_executive_summary_daily', 'Executive summary'],
      ['rpt_ad_performance_daily', 'Ad performance'], ['obt_orders', 'Orders'], ['obt_order_lines', 'Order lines'],
      ['rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters', 'Cohort LTV'], ['dim_stores', 'Stores']],
      'rpt_executive_summary_daily')},
    {id: 'field_search', name: 'Search fields', variable: 'text', ...text},
  ];
}

/** The filters a question's SQL names, as `{{id}}`, in registry order. Unknown names are refused. */
export function filtersIn(sql, options) {
  const named = new Set([...sql.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map(m => m[1]));
  const all = registry(options);
  const unknown = [...named].filter(id => !all.some(f => f.id === id));
  if (unknown.length) throw new Error(`Unknown foundation filter ${unknown.map(id => `{{${id}}}`).join(', ')}; add it to src/filters.mjs.`);
  return all.filter(f => named.has(f.id));
}

/** The Metabase dashboard parameter for a filter: its definition without the SQL binding. */
export function parameter({column: _column, variable: _variable, ...definition}) {
  return {slug: definition.id, ...definition};
}

/**
 * The dashboard parameters for filters any of its questions consume, in registry order. With one
 * store there is no store to choose: questions keep their Store tag, and --store's default.
 */
export function dashboardParameters(ids, options) {
  return registry(options).filter(f => ids.has(f.id) && f.dashboard !== false && !(f.id === 'store' && options.singleStore)).map(parameter);
}
