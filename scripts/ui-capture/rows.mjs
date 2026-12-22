// Synthetic result sets for visual review. The renderer gets the installed column names,
// units and visualization settings. These rows never run the foundation's BigQuery SQL.
import published from '../../contracts/dashboard-metrics-v1/definitions.json' with {type: 'json'};
import {tables, columnFormats} from '../../tests/fixtures.mjs';
import {questions, presetRows, SOURCES} from '../../foundation/questions.mjs';

function commerce(net_revenue, summary_orders, ad_spend, sessions) {
  return {net_revenue, summary_orders, net_revenue_per_summary_order: net_revenue / summary_orders,
    ad_spend, mer: net_revenue / ad_spend, sessions};
}
const measures = commerce(62480.50, 812, 14860, 21046);
const previous = commerce(56857.26, 758, 14142.17, 19152);
const lastYear = commerce(53733.23, 720, 13547.78, 18446);
const geography = {net_revenue: 62480.50, orders: 812, mapped_coverage: 0.97};
const dates = Array.from({length: 28}, (_, i) => `2026-10-${String(1 + i).padStart(2, '0')}`);
const channels = ['Online DTC', 'Amazon', 'Retail', 'Wholesale'];
const platforms = ['Meta', 'Google', 'TikTok'];
const products = ['Cotton weekend tote', 'Canvas shoulder bag', 'Linen travel pouch', 'Wool scarf', 'Weekend duffel'];
const scaled = (obj, factor) => Object.fromEntries(Object.entries(obj).map(([key, value]) =>
  [key, Math.round(value * factor * (Number.isInteger(value) ? 1 : 100)) / (Number.isInteger(value) ? 1 : 100)]));
const prefixed = (prefix, obj) => Object.fromEntries(Object.entries(obj).map(([key, value]) => [prefix + key, value]));
const compared = obj => ({start_date: '2026-10-01', ...obj, ...prefixed('compare_', scaled(obj, .91)), ...prefixed('compare2_', scaled(obj, .86))});
const cohorts = ['May 2026', 'Jun 2026', 'Jul 2026', 'Aug 2026', 'Sep 2026', 'Oct 2026'];
const cohortRate = (month, index) => month === 0 ? 1 : .47 / (1 + month * .32) + index * .012;
const cohortValue = (month, index) => 28 + month * 4.5 + index * 1.8;
const matrixCohorts = [...['Nov 2025','Dec 2025','Jan 2026','Feb 2026','Mar 2026','Apr 2026'], ...cohorts];
const matrix = matrixCohorts.map((cohort, i) => {
  const row = {cohort, cohort_size: 220 + 12 * i, last_elapsed_month:11-i};
  for (let m = 0; m < 12; m++) {
    row['rate_month_' + m] = m + i < matrixCohorts.length ? Math.round(row.cohort_size * cohortRate(m, i - 6)) / row.cohort_size : null;
    row['value_month_' + m] = m + i < matrixCohorts.length ? cohortValue(m, i - 6) : null;
  }
  return row;
});
const areas = ['US', 'CA', 'GB', 'AU'];
const stores = ['North shop', 'West shop'];
// Difference of rounded running totals assigns whole orders and exact cents across the period.
function daysFor(total, phase) {
  const weights = dates.map((_, i) => 1 + .2 * Math.sin(i + phase));
  const sum = weights.reduce((a, b) => a + b, 0);
  let cumulative = 0;
  return weights.map(weight => {
    const before = cumulative / sum;
    cumulative += weight;
    const part = (value, unit) => (Math.round(value * unit * cumulative / sum) - Math.round(value * unit * before)) / unit;
    return commerce(part(total.net_revenue, 100), part(total.summary_orders, 1), part(total.ad_spend, 100), part(total.sessions, 1));
  });
}
const currentDays = daysFor(measures, 0);
const previousDays = daysFor(previous, .4);
const cents = amount => Math.round(amount * 100) / 100;
// Round cumulative shares, then take differences so that each day is a whole number
// of orders and cents and all days add to the same period allocation.
function splitAt(revenueCents, orders) {
  return {gross: Math.round(revenueCents * 1.12), discount: -Math.round(revenueCents * .08),
    newRevenue: Math.round(revenueCents * .6), newOrders: Math.round(orders * .6)};
}
function businessRow(period, row, split, days_with_rows) {
  const new_revenue = split.newRevenue / 100, new_orders = split.newOrders;
  const repeat_revenue = cents(row.net_revenue - new_revenue), repeat_orders = row.summary_orders - new_orders;
  const demand_before_returns = (split.gross + split.discount) / 100;
  return {period, ...row, gross_revenue: split.gross / 100, discounts: split.discount / 100, demand_before_returns,
    refunds: cents(row.net_revenue - demand_before_returns), spend_per_order: row.ad_spend / row.summary_orders,
    spend_per_session: row.ad_spend / row.sessions, spend_share_of_revenue: row.ad_spend / row.net_revenue,
    new_revenue, new_orders, new_revenue_per_order: new_revenue / new_orders, repeat_revenue, repeat_orders,
    repeat_revenue_per_order: repeat_revenue / repeat_orders, repeat_share_of_revenue: repeat_revenue / row.net_revenue, days_with_rows};
}
let runningCents = 0, runningOrders = 0;
const businessDays = currentDays.map((row, i) => {
  const before = splitAt(runningCents, runningOrders);
  runningCents += Math.round(row.net_revenue * 100);
  runningOrders += row.summary_orders;
  const after = splitAt(runningCents, runningOrders);
  const daily = Object.fromEntries(Object.keys(after).map(key => [key, after[key] - before[key]]));
  return businessRow(dates[i], row, daily, 1);
});
const businessTotal = businessRow('Selected period total', measures, splitAt(runningCents, runningOrders), dates.length);
const business = [businessTotal, ...businessDays.toReversed()].map((row,i,rows)=>{
  const prior=i ? rows[i+1]?.net_revenue : null;
  return {...row,net_revenue_difference:prior==null ? null : cents(row.net_revenue-prior),net_revenue_change:prior ? row.net_revenue/prior-1:null};
});
function allocate(amount, shares, precision = 100) {
  let allocated = 0;
  return shares.map((share, index) => {
    const part = index === shares.length - 1 ? amount - allocated : amount * share;
    const rounded = Math.round(part * precision) / precision;
    allocated += rounded;
    return rounded;
  });
}
const weights = [.54, .25, .14, .07];
const breakdown = (names, current, prior, shares = weights) => {
  const amounts = allocate(current, shares), baselines = allocate(prior, shares);
  return names.map((name, i) => ({name, value: amounts[i], compare_value: baselines[i],
    value_difference: cents(amounts[i] - baselines[i]), value_change: amounts[i] / baselines[i] - 1, share_of_total: amounts[i] / current}));
};
const rank = breakdown(products, measures.net_revenue, previous.net_revenue, [.29,.24,.20,.16,.11]);
const byChannel = breakdown(channels, measures.net_revenue, previous.net_revenue);
const platformShares = [.48,.32,.20];
const adSpend = breakdown(platforms, measures.ad_spend, previous.ad_spend, platformShares);
const platformRows = adSpend.map(({name: ad_platform, value: ad_spend}, i) => {
  const impressions = Math.round(ad_spend * (40 + i)), clicks = Math.round(impressions * (.016 + .001 * i));
  const platform_conversions = Math.round(clicks * .042), platform_revenue = cents(ad_spend * (3.6 - .2 * i));
  return {ad_platform, ad_spend, impressions, clicks, platform_conversions, platform_revenue,
    platform_roas: platform_revenue / ad_spend, cost_per_platform_conversion: ad_spend / platform_conversions, click_through_rate: clicks / impressions};
});
// Allocate paid delivery once. Every breakdown recomputes rates from these additive measures.
const delivery = ['impressions','clicks','ad_spend','platform_conversions','platform_revenue'];
function summarizeDelivery(records) {
  const totals = Object.fromEntries(delivery.map(key => [key, cents(records.reduce((sum,r) => sum + r[key], 0))]));
  return {...totals, click_through_rate: totals.clicks / totals.impressions, platform_roas: totals.platform_revenue / totals.ad_spend,
    cost_per_platform_conversion: totals.ad_spend / totals.platform_conversions};
}
function divideDelivery(source, shares) {
  const splits = Object.fromEntries(delivery.map(key => [key, allocate(source[key], shares, ['impressions','clicks','platform_conversions'].includes(key) ? 1 : 100)]));
  return shares.map((_,i) => summarizeDelivery([Object.fromEntries(delivery.map(key => [key,splits[key][i]]))]));
}
const dailyAds = divideDelivery(summarizeDelivery(platformRows), currentDays.map(day => day.ad_spend / measures.ad_spend));
// Allocate running spend to platforms, then subtract consecutive allocations. Both the
// daily total and each platform's period total keep their last cent.
let spendToDate = 0;
let priorAllocation = platforms.map(() => 0);
const paidTrend = currentDays.flatMap((day, i) => {
  spendToDate = cents(spendToDate + day.ad_spend);
  const amounts = allocate(spendToDate, platformShares);
  const records = platforms.map((ad_platform, j) => ({
    period: dates[i], ad_platform, value: cents(amounts[j] - priorAllocation[j])
  }));
  priorAllocation = amounts;
  return records;
});
const formats = ['Video','Carousel','Image'];
const creativeRows = platformRows.flatMap((platform, p) => divideDelivery(platform,[.40,.29,.21,.10]).slice(0,3).map((ad,i) => ({
  creative_title: products[(p+i)%products.length] + ' · ' + formats[i],
  ...ad, ad_platform: platform.ad_platform, image_url: null, creative_format: formats[i], first_spend: ['2026-09-03','2026-10-06','2026-10-21'][(p+i)%3],
  compare_ad_spend: cents(ad.ad_spend / 1.09), ad_spend_change: .09, compare_platform_roas: 3.25, platform_roas_change: ad.platform_roas / 3.25 - 1,
  creative_body: 'Autumn collection', call_to_action: 'Shop now', ad_url: null, creative_id: 'sample-' + p + i
}))).sort((a,b) => b.ad_spend - a.ad_spend);
const creative = summarizeDelivery(creativeRows);
function creativeGroups(groups, key, select) {
  return groups.map(label => {
    const members = creativeRows.filter(row => select(row) === label);
    const totals = summarizeDelivery(members);
    return {[key]: label, creatives: members.length, ad_spend: totals.ad_spend, share_of_spend: totals.ad_spend / creative.ad_spend,
      click_through_rate: totals.click_through_rate, platform_roas: totals.platform_roas};
  });
}
const launches = ['Running before Oct 1','Week of Oct 5','Week of Oct 19'];
const groupGeo = (labels, key, shares, orders, revenue, prior) => {
  const counts = allocate(orders, shares, 1);
  return breakdown(labels, revenue, prior, shares).map((r,i) => ({[key]: r.name, orders: counts[i], net_revenue: r.value,
    net_revenue_per_order: r.value / counts[i],
    compare_net_revenue: r.compare_value, net_revenue_difference:r.value_difference, net_revenue_change: r.value_change}));
};
const countries = groupGeo([...areas, '(unknown)'], 'country', [.6,.22,.10,.05,.03], geography.orders, geography.net_revenue, previous.net_revenue)
  .map(row => ({...row, map_orders: row.orders || null, share_of_net_revenue: row.net_revenue / geography.net_revenue}));
const states = groupGeo(['CA','NY','TX','WA'], 'region', weights, countries[0].orders, countries[0].net_revenue, countries[0].compare_net_revenue);
const locations = [...states.map(row => ({country: 'US', ...row})), ...countries.slice(1).flatMap((r,i) =>
  groupGeo([['ON','BC'],['England','Scotland'],['NSW','VIC'],['(unknown)']][i], 'region', i === 3 ? [1] : [.62,.38],
    r.orders, r.net_revenue, r.compare_net_revenue).map(region => ({country: r.country, ...region})))];
const changes = dates.map((date,i) => ({date, comparison_date: new Date(Date.parse(date) - 28*86400000).toISOString().slice(0,10),
  net_revenue: currentDays[i].net_revenue, compare_net_revenue: previousDays[i].net_revenue,
  net_revenue_difference: cents(currentDays[i].net_revenue - previousDays[i].net_revenue), net_revenue_change: currentDays[i].net_revenue / previousDays[i].net_revenue - 1}));
const purchaseTypes = breakdown(['New-customer orders', 'Repeat-customer orders'], measures.net_revenue, previous.net_revenue, [.6,.4]);
// The two classified groups exhaust this fixture. SQL still emits the residual row.
purchaseTypes.push({name: 'Unclassified balance', value: 0, compare_value: 0, value_difference: 0});
const purchaseOrders = [businessTotal.new_orders, businessTotal.repeat_orders, 0];
const deductionLines = total => [cents(total*1.12), -cents(total*.08), cents(total - cents(total*1.12) + cents(total*.08)), total];
const deductions = deductionLines(measures.net_revenue), previousDeductions = deductionLines(previous.net_revenue);
const comparison = ['Selected period', 'Previous 28 days', 'Same period last year'].map((period, i) => ({period, start_date: ['2026-10-01','2026-09-03','2025-10-01'][i],
    end_date: ['2026-10-28','2026-09-30','2025-10-28'][i], ...Object.fromEntries(['net_revenue','summary_orders','ad_spend','mer'].flatMap(name => [
      ['period_' + name, [measures, previous, lastYear][i][name]], [name + '_change', i ? measures[name] / [measures, previous, lastYear][i][name] - 1 : null]]))}));
const productMoney = amount => amount.toLocaleString('en-US', {style: 'currency', currency: 'USD'});
const productRows = rank.map(({name, ...metrics}) => ({image_url: null, product_title: name, variant_title: 'Standard', period_presence:'Both periods', ranked_measure:'Net revenue', ...metrics,
  selected_display: productMoney(metrics.value), prior_display: productMoney(metrics.compare_value), change_display: productMoney(metrics.value_difference),
  refund_rate: .032, missing_cost_lines: 0, zero_cost_lines: 0}));
const subscriptionDays = [];
const openingSubscriptions = 460;
// Sixty opening subscribers each hold one additional subscription. The day's
// starts and endings are single-subscription customers entering or leaving.
const extraSubscriptions = 60;
let active = openingSubscriptions;
for (const [i, date] of dates.entries()) {
  const starts = [8, 7, 4, 5, 11, 9, 6][i % 7];
  const passive=1;
  const cancellations = [3, 5, 2, 6, 4, 3, 1][i % 7];
  active += starts - cancellations - passive;
  subscriptionDays.push({date, subscriptions_active: active, subscriptions_new: starts, subscriptions_cancelled: cancellations, subscriptions_cancelled_passive:passive});
}
const inventoryLocations = ['North warehouse', 'Downtown shop', 'West warehouse'];
const stock = [[0, 8, 24, 13, 33], [3, 0, 9, 11, 4], [6, 21, 1, 16, 12]];
const inventory = stock.flatMap((quantities, location) => quantities.map((quantity, item) => ({
  sku: 'SKU-' + (201 + item), product_title: products[item], inventory_location_name: inventoryLocations[location],
  snapshot_utc: dates.at(-1) + ' 08:00:00 UTC', inventory_quantity_available: quantity,
  inventory_quantity_on_hand: quantity + item % 3, inventory_quantity_committed: item % 3, inventory_quantity_incoming: quantity ? 0 : 24,
}))).sort((a, b) => a.inventory_quantity_available - b.inventory_quantity_available);
const stockCover = products.map((product, i) => {
  const sku = 'SKU-' + (201 + i);
  const available = inventory.filter(row => row.sku === sku).reduce((sum, row) => sum + row.inventory_quantity_available, 0);
  const sold = [70, 32, 0, 19, 12][i];
  const other = [4, 0, 6, 0, 0][i];
  return {store_id: 'store-1', product, variant: ['Natural', 'Black', 'Sand', 'Grey', 'Olive'][i], variant_key: 'Variant-' + (201 + i),
    available_units: available, sold_units: sold, other_source_units: other,
    cover_days: sold ? Math.round(Math.max(available, 0) * 280 / sold) / 10 : null,
    stock_timing: 'Since window start', sales_status: sold ? 'Sales observed' : other ? 'Sold only through other sources' : 'No recent sales'};
}).sort((a, b) => (a.cover_days ?? Infinity) - (b.cover_days ?? Infinity));
const ticketArrivals = dates.map((day, i) => ({day, tickets_received: [11, 8, 14, 10, 17, 6, 4][i % 7] + Math.floor(i / 7)}));
const ticketClosures = dates.map((day, i) => ({day, closed_count: [9, 13, 8, 16, 12, 5, 3][i % 7] + Math.floor(i / 7)}));
const closedByTeam = allocate(ticketClosures.reduce((n, row) => n + row.closed_count, 0), [.65,.35], 1);
const openedByChannel = allocate(ticketArrivals.reduce((n, row) => n + row.tickets_received, 0), [.65,.35], 1);
const fulfillment = [109, 88, 75, 65, 52, 41, 34, 28, 23, 18, 12, 9, 6, 4].map((age_hours, i) => ({
  store_id: 'store-1', order_name: '#' + (9250 + i), products: products[i % products.length],
  fulfillment_status: i % 4 === 0 ? 'Partially fulfilled' : 'Unfulfilled', remaining_units: 1 + i % 3, age_hours,
  shopify_admin_url: 'https://admin.shopify.com/store/example-store/orders/' + (5550001000 + i),
}));
const tickets = [96, 77, 68, 52, 45, 35, 32, 21, 17, 14, 11, 8, 7, 3, 2].map((age_hours, i) => ({
  ticket_id: String(1480 + i), subject: ['Where is my order?', 'Change my shipping address', 'Start a return', 'Item arrived damaged',
    'Discount code not applied'][i % 5], ticket_status: 'Open', age_hours, priority: i % 4 === 0 ? 'High' : 'Normal',
  team: i%7===0 ? 'Unassigned':i % 3 === 0 ? 'Customer care' : 'Returns', channel: i % 2 ? 'Chat' : 'Email',
  assignee: i % 5 === 4 ? 'Unassigned' : ['Sam Lee', 'Alex Kim', 'Riley Park'][i % 3],
  help_desk_url: 'https://example.gorgias.com/app/ticket/' + (1480 + i),
}));
// Like the SQL, only bands with open records appear.
function ageBands(queue) {
  const bands = [[24, 'Under 1 day'], [48, '1–2 days'], [72, '2–3 days'], [168, '3–7 days'], [720, '7–30 days'], [2160, '30–90 days'], [Infinity, '90+ days']];
  return bands.map(([limit, age_band], i) => ({age_band, backlog_total: queue.length,
    queue_records: queue.filter(row => row.age_hours < limit && row.age_hours >= (bands[i - 1]?.[0] ?? 0)).length}))
    .filter(row => row.queue_records);
}
const channelOrders = [['Paid search', 231], ['Email', 189], ['Organic search', 156], ['Direct', 124], ['Paid social', 80], ['(other)', 6], ['No primary channel', 12],['No signals',10],['Conflicting primary channels',4]];
const attributedOrders = channelOrders.reduce((total, [, orders]) => total + orders, 0);
const assignedShare = channelOrders.slice(0,6).reduce((n,row)=>n+row[1],0)/attributedOrders;
const placeholderShare = channelOrders.find(([name]) => name === '(other)')[1] / attributedOrders;
const campaigns = platformRows.map((row, i) => ({
    campaign_name: ['Autumn collection','Everyday essentials','New arrivals'][i], ad_spend: row.ad_spend,
    ad_spend_difference:adSpend[i].value_difference, platform_roas:row.platform_roas, roas_difference:i ? .3 : -.35,
    platform_conversions:row.platform_conversions,review: !i && adSpend[i].value_difference>0 ? 'Spend up, return down' : 'Spend up, return up',
    ad_platform:row.ad_platform, platform_revenue:row.platform_revenue, impressions:row.impressions, clicks:row.clicks,
    click_through_rate:row.click_through_rate, cost_per_click:row.ad_spend/row.clicks, cost_per_platform_conversion:row.cost_per_platform_conversion,
    ad_account_id:'account-'+i, ad_campaign_id:'campaign-'+i, source_system:['meta_ads','google_ads','tiktok_ads'][i]
  }));

export const rows = {

  subscriber_movement: subscriptionDays.toReversed().map(day => ({
    day: day.date, active_people: day.subscriptions_active - extraSubscriptions,
    first_time_people: day.subscriptions_new - 2, returning_people: 2,
    active_losses: day.subscriptions_cancelled, passive_losses: day.subscriptions_cancelled_passive,
  })),
  "subscriber_cohorts": [
    {
      "signup_month": "August 2026",
      "people": 125,
      "month_1": 88,
      "month_2": null,
      "month_3": null,
      "month_6": null,
      "month_12": null
    },
    {
      "signup_month": "July 2026",
      "people": 132,
      "month_1": 86,
      "month_2": 79,
      "month_3": null,
      "month_6": null,
      "month_12": null
    },
    {
      "signup_month": "June 2026",
      "people": 120,
      "month_1": 90,
      "month_2": 82,
      "month_3": 76,
      "month_6": null,
      "month_12": null
    },
    {signup_month: "September 2025", people: 100, month_1: 90, month_2: 85, month_3: 81, month_6: 70, month_12: 61}
  ],
  "cancel_reasons": [
    {
      "reason": "Too much product",
      "product": "Everyday tote",
      "variant":"SKU-201","cadence": "1 month",
      "ended": 19
    },
    {
      "reason": "Reason unknown",
      "product": "Linen set",
      "variant":"SKU-203","cadence": "2 months",
      "ended": 9
    }
  ],
  "mrr_exposure": [
    {
      "currency": "USD",
      "monthly_run_rate": 14250,
      "unknown_mrr_subscriptions": 1,
      "platform":"Recharge", "active_recovery_mrr":575, "at_risk_mrr": 0,
      "excluded_bundles": 2
    }
  ],
  "collections": [
    {
      "currency": "USD",
      "billing_type": "Checkout",
      "settlements": 24,
      "collected": 1450
    },
    {
      "currency": "USD",
      "billing_type": "Recurring",
      "settlements": 70,
      "collected": 3620
    }
  ],
  billing_totals: [
    {billing_state: 'Failed', currency: 'USD', charges: 12, amount_due: 486},
    {billing_state: 'Scheduled', currency: 'USD', charges: 164, amount_due: 5740},
  ],
  "billing_queue": [
    {
      "billing_state": "Failed",
      "charge": "CH-302",
      "due": "2026-10-27",
      "currency": "USD",
      "amount_due": 48,
      "failure": "Card declined",
      "retry": "2026-10-29 10:00 UTC"
    },
    {
      "billing_state": "Scheduled",
      "charge": "CH-310",
      "due": "2026-10-30",
      "currency": "USD",
      "amount_due": 35,
      "failure": null,
      "retry": null
    }
  ],
  "first_renewal": [
    {
      "signup_month": "June 2026",
      "eligible_people": 130,
      "renewed_people": 101,
      "renewal_pct": 77.7
    },
    {
      "signup_month": "May 2026",
      "eligible_people": 120,
      "renewed_people": 99,
      "renewal_pct": 82.5
    }
  ],
  "cohort_value": [
    {
      "store_id":"store-1",
      "signup_month": "July 2026",
      "currency": "USD",
      "people": 120,
      "value_per_person": 97.6
    },
    {
      "store_id":"store-1",
      "signup_month": "June 2026",
      "currency": "USD",
      "people": 130,
      "value_per_person": 105.3
    }
  ],
  stock_cover: stockCover,
  renewal_stock: [
    ...stockCover.slice(0, 3).map((stock, i) => {
      const due = [stock.available_units + 4, stock.available_units, 3][i];
      return {store_id: stock.store_id, product: stock.product, variant: stock.variant, variant_key: stock.variant_key, sku:stock.variant_key.replace("Variant-","SKU-"),
        due_units: due, available_units: stock.available_units, short_units: Math.max(0, due - stock.available_units),
        stock_status: due > stock.available_units ? 'Shortfall' : 'Sufficient stock', next_due: '2026-10-30'};
    }),
    {store_id: 'store-1', product: 'Retired gift set', variant: null, variant_key: null, sku:null, due_units: 5,
      available_units: null, short_units: null, stock_status: 'Unknown · variant unmatched', next_due: '2026-11-02'},
    {store_id: 'store-1', product: 'New gift set', variant: 'Holiday', variant_key: 'NEW-GIFT', sku:null, due_units: 3,
      available_units: null, short_units: null, stock_status: 'Unknown · no eligible stock position', next_due: '2026-11-03'},
  ].sort((a,b) => {
    const priority = r => r.short_units > 0 ? 0 : r.short_units === null ? 1 : 2;
    return priority(a) - priority(b) || b.short_units - a.short_units || a.next_due.localeCompare(b.next_due);
  }),
  "service_quality": [
    {
      "source_system": "Gorgias",
      "team": "Customer care",
      "channel": "Email",
      "closed_count": closedByTeam[0],
      "agent_handled": Math.floor(closedByTeam[0] * .8),
      "resolution_hours": 12.3,
      "single_message_pct": 41.2,
      "csat": 4.6,
      "responses": 17,
      "csat_response_rate": Math.round(1000 * 17 / closedByTeam[0]) / 10
    },
    {
      "source_system": "Gorgias",
      "team": "Returns",
      "channel": "Chat",
      "closed_count": closedByTeam[1],
      "agent_handled": Math.floor(closedByTeam[1] * .7),
      "resolution_hours": 2.1,
      "single_message_pct": 63.5,
      "csat": 4.3,
      "responses": 9,
      "csat_response_rate": Math.round(1000 * 9 / closedByTeam[1]) / 10
    }
  ],
  closed_tickets: ticketClosures,
  undated_closures: [{undated_closed: 3}],
  "first_reply": [
    {
      "source_system":"Gorgias", "channel": "Email",
      "opened_count": openedByChannel[0],
      "replied_count": Math.floor(openedByChannel[0] * .90),
      "first_reply_hours": 2.4,
      "replied_within_target_share": .935
    },
    {
      "source_system":"Gorgias", "channel": "Chat",
      "opened_count": openedByChannel[1],
      "replied_count": Math.floor(openedByChannel[1] * .88),
      "first_reply_hours": 0.2,
      "replied_within_target_share": .988
    }
  ],
  journey_health:[{coverage:'Comparable',orders:180,share_of_total:.9,switched:30,returned:7},{coverage:'No linked journey',orders:20,share_of_total:.1,switched:0,returned:0}],
  channel_roles:[
    {channel:'Paid search',first_credit:120,linear_credit:110.5,last_credit:100,credit_change:-20,assists:4},
    {channel:'Organic search',first_credit:60,linear_credit:69.5,last_credit:80,credit_change:20,assists:3}],
  journey_paths:[
    ['Paid search','Paid search',95,3,67,7],['Organic search','Organic search',55,4,29,10],
    ['Paid search','Organic search',25,25,8,10],['Organic search','Paid search',5,5,2,1]
  ].map(([opener,closer,orders,multiple_channels,same_day,after_week]) => ({opener,closer,orders,multiple_channels,same_day,after_week,measured:orders})),
  journey_evidence:[
    ['Paid search','Paid search',114,24,12],['Organic search','Organic search',60,11,3],
    ['Direct','No linked journey',20,7,4],['(other)','Paid search',6,2,1]
  ].map(([primary_label,discovery,orders,survey_orders,discount_orders],i) => ({primary_label,discovery,orders,survey_orders,discount_orders,order_key:'sample-'+i})),
  paid_attribution:[
    {platform:'Meta',campaign:'Summer',creative:'Tote in motion',credit_scope:'Ad',spend:900,platform_conversions:31,first_credit:22,linear_credit:19.5,last_credit:18,placement_count:2,listed_spend_share:1,listed_last_share:1},
    {platform:'Google',campaign:'Brand',creative:'Store name',credit_scope:'Brand',spend:320,platform_conversions:25,first_credit:0,linear_credit:0,last_credit:0,placement_count:2,listed_spend_share:1,listed_last_share:1}],
  // Attribution health counts valid Online DTC orders, renewals left out: 4,120 orders, all tracked.
  mta_health:[['All orders',4120,618000],['Tracked journey',4120,618000],['With a visit before purchase',4010,601000],['Marketing channel',2530,389000],['Ad',820,131000],
    ['Campaign',760,124000],['Ad group',790,127000],['Landing page',4010,601000],['Email/SMS',1240,176000]]
    .map(([dimension,orders,revenue]) => ({dimension,orders,order_share:orders/4120,revenue,revenue_share:revenue/618000})),
  mta_reasons:[['Creditable to a channel','Creditable',2530,389000],['No tracked journey','Worth checking',0,null],['No qualifying visit','Worth checking',110,14000],
    ['Tagged, but no channel rule matches','Worth checking',230,35000],['Only untagged visits','Worth checking',230,36000],
    ['Email or SMS, no creditable channel','Not credited by design',1000,141000],['A channel the models never credit','Not credited by design',20,3000]]
    .map(([reason,reason_group,orders,revenue]) => ({reason,reason_group,orders,order_share:orders/4120,revenue})),
  mta_sources:[{source_system:'Ga4',orders:2310,order_share:2310/4120,revenue:352000,visited_share:0.98,creditable_share:0.66},
    {source_system:'Elevar',orders:1810,order_share:1810/4120,revenue:266000,visited_share:0.965,creditable_share:0.56}],
  mta_compare:[['Same channel',2100,319000],['Different channel',250,41000],["Order source the models don't credit",150,24000],['No journey credit',1590,229000],['No clear order source',30,5000]]
    .map(([comparison,orders,revenue],i)=>({comparison,orders,revenue,order_key:'sample-'+i,
      order_source:['Google','Meta','Email','Meta',null][i],journey_last:['Google','Google','Meta',null,'Google'][i]})),
  mta_examples:[{reason:'Tagged, but no channel rule matches',order_key:'sample-7',source_system:'Ga4',visit_example:'shopify / web',source_medium:'google / cpc',campaign:'(not set)',
    referrer:null,landing_page:'/shop',revenue:160,next_step:'Check visit tags with SourceMedium support'}],
  mta_model_totals:[{modeled_purchases:2530,attributable_revenue:389000}],
  mta_depth:[['1',2030,311000,0],['2',430,66000,430],['3',70,12000,70]].map(([distinct_values,purchases,revenue,can_differ]) =>
    ({distinct_values,purchases,purchase_share:purchases/2530,revenue,can_differ})),
  mta_models:[['Organic search',168000,161000,152000,1120,1080,1010],['Affiliate',61000,70000,80000,350,400,460],
    ['Meta',98000,92000,88000,640,610,580],['Google search non brand',62000,66000,69000,420,440,480]]
    .map(([dimension_value,first_revenue,linear_revenue,last_revenue,first_conversions,linear_conversions,last_conversions]) =>
      ({dimension_value,first_revenue,linear_revenue,last_revenue,first_to_last_change:last_revenue-first_revenue,first_conversions,linear_conversions,last_conversions})),
  mta_days:[['Organic search',1120,4.9,168000],['Affiliate',350,15.9,61000],['Meta',640,8.7,98000],['Google search non brand',420,26,62000]]
    .map(([first_value,purchases,average_days,revenue]) => ({first_value,purchases,average_days,revenue})),
  mta_ads:[
    {image_url:null,platform:null,ad_id:null,ad_name:'Not matched to a specific ad',campaign:null,tactic:null,spend:812.40,first_revenue:2904.11,
      linear_revenue:3120.75,last_revenue:3381.20,platform_revenue:1204.66,first_roas:null,linear_roas:null,last_roas:null,ad_count:2},
    {image_url:null,platform:'Meta',ad_id:'6885605',ad_name:'Tote in motion',campaign:'Summer',tactic:'prospecting',spend:7318.22,first_revenue:8421.91,
      linear_revenue:7455.46,last_revenue:7031.52,platform_revenue:19085.69,first_roas:8421.91/7318.22,linear_roas:7455.46/7318.22,last_roas:7031.52/7318.22,ad_count:2},
    {image_url:null,platform:'Google',ad_id:'8110804',ad_name:'Canvas search',campaign:'Shopping',tactic:'prospecting',spend:2522.69,first_revenue:3636.71,
      linear_revenue:994.63,last_revenue:362.80,platform_revenue:4248.13,first_roas:3636.71/2522.69,linear_roas:994.63/2522.69,last_roas:362.80/2522.69,ad_count:2}],
  model_comparison:[
    {channel:'Paid search',first_credit:152,last_credit:119},
    {channel:'Organic search',first_credit:85,last_credit:94},
    {channel:'Paid social',first_credit:32,last_credit:56}],
  fulfillment_history: dates.map((snapshot_date,i) => ({snapshot_date,open_count:8 + i%5, observed_sources:1, period_sources:1, observed_utc:snapshot_date+' 08:00:00 UTC'})),
  support_history: dates.map((snapshot_date,i) => ({snapshot_date,open_count:12 + i%5, observed_sources:1, period_sources:1, observed_utc:snapshot_date+' 08:00:00 UTC'})),
  shipping_speed: [
  {
    "created_week": "2026-10-19",
    "eligible_orders": 80,
    "observed_ships": 71,
    "fulfill_hours": 14.6,
    "shipped_within_target_share": .925,
    "observed_deliveries": 62,
    "transit_hours": 42.1
  },
  {
    "created_week": "2026-10-26",
    "eligible_orders": 67,
    "observed_ships": 48,
    "fulfill_hours": 12.4,
    "shipped_within_target_share": .962,
    "observed_deliveries": 33,
    "transit_hours": 39.2
  }
],
  assignment_summary: [{assigned_share:assignedShare, placeholder_share:placeholderShare}],
  eligible_order_total: [{eligible_order_count: attributedOrders}],
  subscriptions: subscriptionDays,
  subscription_movement: [{end_date: dates.at(-1), compare_period_starts: 182, compare_period_cancellations: 91, compare_period_passive: 30, opening_active:openingSubscriptions,closing_active:active,period_passive:subscriptionDays.length,period_starts: subscriptionDays.reduce((n, d) => n + d.subscriptions_new, 0),
    period_cancellations: subscriptionDays.reduce((n, d) => n + d.subscriptions_cancelled, 0)}],
  subscription_list: dates.toReversed().slice(0, 12).map((date, i) => ({subscription_id: 'SUB-' + (5500 - i),
    subscription_status: i % 5 === 4 ? 'Cancelled' : 'Active', created_utc: date + ' 10:15:00 UTC'})),
  inventory, inventory_locations: inventoryLocations.map((location, i) => ({
    location, available_units: stock[i].reduce((total, n) => total + n, 0),
  })).sort((a, b) => b.available_units - a.available_units),
  inventory_totals: [{available_units: inventory.reduce((n, r) => n + r.inventory_quantity_available, 0),
    out_of_stock_positions: inventory.filter(r => r.inventory_quantity_available <= 0).length, oldest_stock_day: dates.at(-1), latest_stock_day: dates.at(-1), older_positions: 0, undated_positions: 0, eligible_positions: inventory.length}],
  fulfillment_summary:[{oldest_hours:Math.max(...fulfillment.map(r=>r.age_hours)),known_units:fulfillment.reduce((n,r)=>n+r.remaining_units,0),
    partial_orders:fulfillment.filter(r=>r.fulfillment_status==='Partially fulfilled').length}],
  support_summary:[{oldest_hours:Math.max(...tickets.map(r=>r.age_hours)),unassigned_tickets:tickets.filter(r=>r.team==='Unassigned').length}],
  fulfillment, fulfillment_age: ageBands(fulfillment),
  shopify_updates: [{updates_through: '28 Oct 08:00'}], customer_service: tickets, service_age: ageBands(tickets),
  ticket_arrivals: ticketArrivals,
  attribution: channelOrders.map(([marketing_channel, attributed_orders]) => ({
    marketing_channel, attributed_orders, placeholder_share:placeholderShare, assigned_share:assignedShare, eligible_order_count: attributedOrders, share_of_orders_shown: attributed_orders / attributedOrders,
  })),
  // Store 2 has only the core sources: its commerce sources need data or are awaiting a first
  // snapshot, and its purchase journeys are not published.
  module_availability: ['store-1', 'store-2'].flatMap(sm_store_id => Object.entries(SOURCES).map(([table_name, [report_data, connector]]) => {
    const missing = sm_store_id === 'store-2' && !['obt_orders','obt_order_lines','rpt_executive_summary_daily','rpt_ad_performance_daily','rpt_ad_creative_assets','dim_stores','rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters'].includes(table_name);
    const waiting = missing && table_name.endsWith('_backlog_daily');
    const availability = waiting ? 'Awaiting observations' : !missing ? 'Available'
      : table_name === 'obt_purchase_journeys_with_mta_models' ? 'Not published' : 'Needs data';
    return {sm_store_id, report_data, availability, table_name,
      connect_action: missing && !waiting ? 'Connect ' + connector : null,
      connector_url: missing && !waiting ? 'https://urchin.sourcemedium.com/app/store-sources?store=%73%74%6f%72%65%2d%32' : null};
  })).sort((a, b) => Number(['Needs data', 'Not published'].includes(b.availability)) - Number(['Needs data', 'Not published'].includes(a.availability))
    || a.sm_store_id.localeCompare(b.sm_store_id) || a.report_data.localeCompare(b.report_data)),
  kpis: [{start_date: dates[0], ...measures, ...prefixed('compare_', previous), ...prefixed('compare2_', lastYear)}], product_totals: [compared({net_revenue: 62480.50, units: 1940})],
  comparison:comparison.map((row,i)=>{
    const volume_effect=i ? cents((measures.summary_orders-row.period_summary_orders)*row.period_net_revenue/row.period_summary_orders) : null;
    const net_revenue_difference=i ? cents(measures.net_revenue-row.period_net_revenue):null;
    return {...row,net_revenue_difference,volume_effect,value_effect:i ? cents(net_revenue_difference-volume_effect):null};
  }),
  comparison_measures: Object.entries({net_revenue: 'Net revenue', summary_orders: 'Orders', ad_spend: 'Ad spend', mer: 'MER'})
    .flatMap(([key, label]) => comparison.map(row => ({measure_period: label + ' · ' + row.period,
      display_value: key === 'summary_orders' ? String(row.period_summary_orders) :
        row['period_' + key].toLocaleString('en-US', {style: key === 'mer' ? 'decimal' : 'currency',
          currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2}),
      value_change: row[key + '_change'], start_date: row.start_date, end_date: row.end_date}))),
  trend: dates.map((date, i) => ({date, ...currentDays[i], ...prefixed('compare_', previousDays[i])})),
  revenue_changes: changes.toSorted((a,b) => Math.abs(b.net_revenue_difference)-Math.abs(a.net_revenue_difference)).slice(0,3),
  contributions: byChannel.map(r => ({channel: r.name, period_net_revenue: r.value, compare_net_revenue: r.compare_value, net_revenue_difference: r.value_difference})),
  deductions: ['Gross revenue','Discounts','Refunds','Net revenue'].map((measure,i) => ({measure, amount: deductions[i],
    compare_amount: previousDeductions[i], amount_difference: cents(deductions[i]-previousDeductions[i])})),
  purchase_mix: purchaseTypes.map((r,i) => ({purchase_type: r.name, net_revenue: r.value, summary_orders: purchaseOrders[i],
    net_revenue_per_order: purchaseOrders[i] ? r.value / purchaseOrders[i] : null, compare_net_revenue: r.compare_value, net_revenue_difference: r.value_difference})), business,
  store_context: stores.map((store_name, i) => ({store_id: 'store-' + (i + 1), store_name, store_currency: 'USD', time_zone: 'America/New_York', latest_date: dates.at(-1)})),
  stores: stores.map((store_name, i) => {
    const share = i ? .4 : .6;
    return {store_id: 'store-' + (i + 1), store_name, brand_name: 'Sample Brand', logo_url: null, store_currency: 'USD',
      net_revenue: measures.net_revenue * share, net_revenue_change: measures.net_revenue / previous.net_revenue - 1,
      summary_orders: Math.round(measures.summary_orders * share), net_revenue_per_summary_order: measures.net_revenue * share / Math.round(measures.summary_orders * share),
      ad_spend: measures.ad_spend * share, mer: measures.mer, latest_date: dates.at(-1)};
  }),
  platform_periods: ['Selected period total', ...dates.toReversed()].map((period, i) => {
    const row = i === 0 ? summarizeDelivery(platformRows) : dailyAds[dates.length-i];
    return {period, impressions: row.impressions, clicks: row.clicks, click_through_rate: row.clicks / row.impressions,
      cost_per_thousand_impressions: 1000 * row.ad_spend / row.impressions, cost_per_click: row.ad_spend / row.clicks,
      ad_spend: row.ad_spend, platform_conversion_rate: row.platform_conversions / row.clicks, platform_conversions: row.platform_conversions,
      platform_revenue: row.platform_revenue, platform_roas: row.platform_revenue / row.ad_spend,
      platform_revenue_per_conversion: row.platform_revenue / row.platform_conversions, cost_per_platform_conversion: row.ad_spend / row.platform_conversions};
  }),
  creative_coverage: [{ad_platform: 'All platforms', ad_spend: measures.ad_spend}, ...platformRows].map(({ad_platform, ad_spend}, i) => {
    const linked = i ? summarizeDelivery(creativeRows.filter(row => row.ad_platform === ad_platform)) : creative;
    return {ad_platform, linked_share: linked.ad_spend / ad_spend, unlinked_spend: cents(ad_spend - linked.ad_spend), ad_spend};
  }),
  paid_channel: platformRows,
  paid_campaign: campaigns,
  paid_movement: [...new Set(campaigns.map(row => row.review))].map(review => {
    const group = campaigns.filter(row => row.review === review);
    return {review, movement_spend: group.reduce((n,r) => n + r.ad_spend, 0), campaign_count: group.length};
  }).sort((a,b) => b.movement_spend - a.movement_spend),
  paid_trend: paidTrend,
  paid_breakdown: adSpend.map(r => ({name: r.name, ad_spend: r.value, share_of_spend: r.share_of_total, compare_ad_spend: r.compare_value,
    ad_spend_difference: r.value_difference, ad_spend_change: r.value_change})), creative_totals: [{start_date: dates[0], ad_spend: creative.ad_spend,
    platform_roas: creative.platform_roas, creatives: creativeRows.length, new_creatives: creativeRows.filter(row => row.first_spend >= dates[0]).length,
    compare_platform_roas: 3.25, compare2_platform_roas: 3.08}],
  creative_formats: creativeGroups(formats, 'creative_format', row => row.creative_format).map(row => ({...row, compare_ad_spend: cents(row.ad_spend/1.09),
    ad_spend_change: .09, compare_platform_roas: 3.25, platform_roas_change: row.platform_roas/3.25-1})),
  creative_launches: creativeGroups(launches, 'launched', row => row.first_spend < dates[0] ? launches[0] : row.first_spend < dates[14] ? launches[1] : launches[2]),
  creatives: creativeRows.map(row => ({...row, creative_key: row.ad_platform + '/' + row.creative_id})),
  creative_assets: creativeRows.flatMap(row => [
    {asset_role: 'title', asset_text: row.creative_title}, {asset_role: 'body', asset_text: row.creative_body},
  ].map(asset => ({store_id: 'store-1', ad_platform: row.ad_platform, creative_id: row.creative_id, ...asset,
    image_url: null, video_url: null, destination_url: null, asset_video_id: null, asset_id: null, ads: 1,
    asset_pinned_position: asset.asset_role === 'title' ? 'HEADLINE_1' : null, asset_performance_label: null, asset_status: null}))),
  product: productRows, product_explorer: productRows,
  retention: matrix.slice(-cohorts.length).flatMap((row, i) => dates.slice(0, cohorts.length - i).map((_, month_age) => {
    const cohort_rate = row['rate_month_' + month_age], cohort_value = row['value_month_' + month_age];
    const second_purchase_customers = Math.round(row.cohort_size * .6 * (1 - Math.exp(-month_age / 4)));
    return {cohort: row.cohort, month_age, cohort_size: row.cohort_size,
      active_customers: Math.round(row.cohort_size * cohort_rate), second_purchase_customers, retention_rate: cohort_rate,
      second_purchase_rate: second_purchase_customers / row.cohort_size, lifetime_revenue_per_customer: cohort_value * 2,
      gross_profit_lifetime_value: cohort_value, cohort_rate, cohort_value};
  })),
  retention_channels: [{acquisition_channel: 'Online DTC', coverage: 'Showing'}],
  retention_month_one: matrix.slice(0,-1).map(({cohort,cohort_size,rate_month_1,value_month_1},i)=>({cohort,cohort_size,retention_rate:rate_month_1,
    month_age:1,lifetime_revenue_per_customer:value_month_1*2,gross_profit_lifetime_value:value_month_1,
    active_customers:Math.round(rate_month_1*cohort_size),point_change:i ? 100*(rate_month_1-matrix[i-1].rate_month_1) : null})).reverse(),
  retention_matrix: matrix.toReversed(), retention_segments: [],
  geography_totals: [compared(geography)], geography: countries, geography_regions: locations, geography_states: states.map(({region, orders, net_revenue}) => ({region, orders, net_revenue})),
  geography_trend: dates.map((date, i) => ({date, net_revenue: currentDays[i].net_revenue, orders: currentDays[i].summary_orders})),
  orders: dates.toReversed().map((date, i) => ({processed_at: date, order_name: '#' + (9310 - i), store_id: 'store-1', channel: channels[i % 4],
    order_type: 'One-time', payment_status: 'Paid', is_valid: true, cart_units: 2, net_revenue: 85 + 2 * i, source_medium: 'email', country: 'US', region: 'CA', order_key: 'sample-order-' + i})),
  order_detail: [], order_attribution: [], journey_order: [],
  data_health: [['obt_orders', 'Order details'], ['rpt_ad_performance_daily', 'Daily advertising performance'],
    ['rpt_executive_summary_daily', 'Daily commerce summary']].map(([source_table, table_description]) => ({
    source_table, latest_data_date: dates.at(-1), fresh_within_14_days: true, table_description})),
  metric_catalog: published.metrics.map(metric => ({metric_label: metric.metric_label, metric_name: metric.metric_name, metric_category: 'Commerce',
    metric_unit: metric.value_format, metric_description: metric.metric_description,
    calculation: metric.calculation.replace('[filter applied]', metric.filter_condition || ''),
    source_model: metric.underlying_model, time_basis: metric.metric_time_expression, also_known_as: metric.abbreviations_list ?? null})),
  field_dictionary: tables[0].fields.map(field => ({column_name: field.name, data_type: field.base_type.replace('type/', ''),
    value_format: columnFormats[field.name] || null, column_description: ({date: 'Calendar date in the reporting store.',
      sm_store_id: 'Store whose sales are summarized.', sm_channel: 'Sales channel of the reported orders.',
      order_net_revenue: 'Order revenue after discounts and refunds.', order_count: 'Orders attributed to this day and channel.',
      ad_spend: 'Advertising cost recorded for the day.', website_sessions: 'Visits recorded on the storefront.',
      order_gross_revenue: 'Order revenue before discounts and refunds.', new_customer_order_count: 'Orders placed by first-time customers.',
      repeat_customer_order_count: 'Orders placed by returning customers.'})[field.name], is_key_column: false})),
  // Start here shows the presets themselves, the same literal rows the installed SQL returns.
  ...Object.fromEntries(questions.filter(q => q.literal).map(q => [q.key, presetRows(q.key)])),
};

rows.mta_models_chart = rows.mta_models.map(({dimension_value, first_revenue, linear_revenue, last_revenue}) =>
  ({dimension_value, first_revenue, linear_revenue, last_revenue}));
const movement = rows.subscription_movement[0];
rows.subscription_period_comparison = [['Starts','period_starts'],['Active cancellations','period_cancellations'],['Passive endings','period_passive']]
  .map(([measure, key]) => {
    const selected_count = movement[key], prior_count = movement['compare_' + key];
    return {measure, selected_count, prior_count, change_rate: prior_count ? (selected_count - prior_count) / prior_count : null,
      selected_dates: '2026-10-01 – 2026-10-28', prior_dates: '2026-09-03 – 2026-09-30'};
  });
rows.subscription_period_comparison.push({...rows.subscription_period_comparison[0],measure:'Other balance changes',
  selected_count:movement.closing_active-movement.opening_active-movement.period_starts+movement.period_cancellations+movement.period_passive,
  prior_count:null,change_rate:null});
function coverageRows(inputs) {
  const actions = new Set();
  return inputs.map(row => {
    const key = JSON.stringify([row.sm_store_id, row.connect_action]);
    const action = actions.has(key) ? null : row.connect_action;
    actions.add(key);
    return {...row, connect_action: action, connector_url: action ? row.connector_url : null,
      status_detail: action ? (row.availability === 'Not published' ? 'Not published · ' : '') + action
        : row.availability === 'Awaiting observations' ? 'Awaiting first snapshot' : row.availability};
  });
}
for (const recipe of questions.filter(question => question.coverageTables)) {
  rows[recipe.key] = coverageRows(rows.module_availability.filter(row => recipe.coverageTables.includes(row.table_name)));
}
rows.module_availability = coverageRows(rows.module_availability);

// PostgreSQL needs the output schema even when the default filters select zero rows.
const evidenceFields = {evidence_group: 'text', evidence_source: 'text', source_priority: 'bigint', marketing_channel: 'text',
    utm_source: 'text', utm_medium: 'text', inference_method: 'text'};
export const emptyTypes = {
  retention_segments: {segment: 'text', customers: 'bigint'},
  order_detail: {
    order_name: 'text', order_id: 'text', processed_at: 'timestamp', created_at: 'timestamp', channel: 'text',
    sales_channel: 'text', source_system: 'text', order_type: 'text', customer_order_number: 'bigint', payment_status: 'text',
    cart_units: 'numeric', refunded_units: 'numeric', products: 'text', gross_revenue: 'numeric', discounts: 'numeric',
    refunds: 'numeric', net_revenue: 'numeric', shipping: 'numeric', taxes: 'numeric', total_revenue: 'numeric',
    discount_codes: 'text', ships_to: 'text', source_medium: 'text', utm_campaign: 'text', is_valid: 'boolean',
    cancelled_at: 'timestamp', cancellation_reason: 'text', order_key: 'text'
  },
  order_attribution: evidenceFields, journey_order: evidenceFields
};

// Live, for the one store a hosted install takes: today through 14:00 against the same hours of
// the comparison day. Each list row is what the Live list SQL returns, text formatted as it does.
const liveStore = {store_name: stores[0], sm_store_id: 'store-1', currency_code: 'USD'};
const liveFigures = {
  order_gross_revenue_after_discounts_summary: ['Gross after discounts', 'currency', 18420.55, 16980.10],
  order_count_summary: ['Orders', 'count', 142, 131],
  new_customer_order_count_summary: ['New customer orders', 'count', 48, 52],
  repeat_customer_order_count_summary: ['Repeat customer orders', 'count', 94, 79],
  average_order_value_gross: ['Average order value', 'currency', 20110.40 / 142, 18620.00 / 131],
  order_gross_revenue_summary: ['Gross checkout sales', 'currency', 20110.40, 18620.00],
  order_discounts_summary: ['Discounts', 'currency', -1689.85, -1639.90],
  website_sessions_summary: ['Sessions', 'count', 6240, 5910],
  online_dtc_orders_per_website_session_summary: ['Online orders per session', 'ratio', 142 / 6240, 131 / 5910],
  total_ad_spend_summary: ['Ad spend', 'currency', 2450.30, 2610.75],
  marketing_efficiency_ratio_gross_after_discounts_summary: ['Provisional MER', 'ratio', 18420.55 / 2450.30, 16980.10 / 2610.75],
  total_ad_impressions: ['Impressions', 'count', 184300, 196850],
  total_ad_clicks: ['Clicks', 'count', 3120, 2980],
  click_through_rate: ['Click-through rate', 'percent', 3120 / 184300, 2980 / 196850],
  cost_per_click: ['Cost per click', 'currency', 2450.30 / 3120, 2610.75 / 2980],
  cost_per_thousand_impressions: ['Cost per thousand impressions', 'currency', 2450.30 / 184.3, 2610.75 / 196.85],
};
const grouped = value => value.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const liveText = (format, value) => ({currency: 'USD ' + grouped(value), count: Math.round(value).toLocaleString('en-US'),
  percent: (value * 100).toFixed(2) + '%'}[format] ?? value.toFixed(2));
const liveList = names => names.map(metric_name => {
  const [metric, format, value, comparison] = liveFigures[metric_name];
  return {metric, today_value: liveText(format, value), change: comparison > 0 ? (value - comparison) / comparison : null,
    comparison_value: liveText(format, comparison), note: null, ...liveStore, metric_name, value, comparison};
});
const liveDay = '2026-10-28';
const liveHour = h => `${liveDay}T${String(h).padStart(2, '0')}:00:00Z`;
// Running totals through 14:00 that end on the list's figures: a quiet night, then the day's trade.
const shape = [.01, .015, .02, .025, .03, .04, .06, .08, .1, .12, .13, .12, .1, .09, .1];
const running = (total, offset = 0) => shape.map((_, h) => shape.slice(0, h + 1).reduce((a, b) => a + b, 0) / shape.reduce((a, b) => a + b, 0))
  .map((share, h) => total * Math.min(1, share * (1 + offset * Math.sin(h / 2))));
const pacing = (column, today, comparison, round) => {
  const lines = [['Today', running(today)], ['Same weekday last week', running(comparison, .08)]];
  return shape.flatMap((_, h) => lines.map(([series, values]) => ({hour: String(h).padStart(2, '0') + ':00', series,
    [column]: round(values[h]), store_name: liveStore.store_name, sm_store_id: liveStore.sm_store_id,
    currency_code: 'USD', hour_start_at: liveHour(h)})));
};
Object.assign(rows, {
  live_headline: [{date: liveDay, currency_code: 'USD', gross_after_discounts: 18420.55, comparison_gross_after_discounts: 16980.10,
    orders: 142, comparison_orders: 131}],
  live_pacing: pacing('cumulative_sales', 18420.55, 16980.10, v => Math.round(v * 100) / 100),
  live_pacing_orders: pacing('cumulative_order_count', 142, 131, Math.round),
  live_orders: liveList(['order_gross_revenue_after_discounts_summary', 'order_count_summary', 'new_customer_order_count_summary',
    'repeat_customer_order_count_summary', 'average_order_value_gross', 'order_gross_revenue_summary', 'order_discounts_summary']),
  live_sessions: liveList(['website_sessions_summary', 'online_dtc_orders_per_website_session_summary']),
  live_ads: liveList(['total_ad_spend_summary', 'marketing_efficiency_ratio_gross_after_discounts_summary', 'total_ad_impressions',
    'total_ad_clicks', 'click_through_rate', 'cost_per_click', 'cost_per_thousand_impressions']),
  live_status: [['orders', 'Sales'], ['sessions', 'Sessions'], ['ads', 'Advertising']].map(([family, section]) => ({
    store_name: liveStore.store_name, section, state: 'ready', reason: null, captured_through: liveHour(14).replace(':00:00Z', ':40:00Z'),
    table_built_at: liveHour(14).replace(':00:00Z', ':52:00Z'), sm_store_id: liveStore.sm_store_id, family,
    queried_at: liveHour(14).replace(':00:00Z', ':55:00Z')})),
});
