import test from 'node:test';
import assert from 'node:assert/strict';
import {rows} from '../scripts/ui-capture/rows.mjs';

const sum = (entries, column) => Math.round(entries.reduce((n,r) => n + r[column], 0) * 100) / 100;

test('the visual fixture shows the same period revenue in KPIs, comparisons and daily totals', () => {
  const [kpi] = rows.kpis;
  const periods = [kpi.net_revenue, kpi.compare_net_revenue, kpi.compare2_net_revenue];
  assert.deepEqual(rows.comparison.map(row => row.period_net_revenue), periods);
  assert.equal(Math.round(rows.trend.reduce((sum, day) => sum + day.net_revenue, 0) * 100), Math.round(kpi.net_revenue * 100));
  for (const day of rows.trend) {
    assert.equal(day.mer, day.net_revenue / day.ad_spend);
    assert.equal(day.net_revenue_per_summary_order, day.net_revenue / day.summary_orders);
  }
});

test('MTA coverage, gap reasons, Compare and model previews reconcile before rounding', () => {
  const all = rows.mta_health.find(row => row.dimension === 'All orders');
  const eligible = rows.mta_health.find(row => row.dimension === 'Marketing channel');
  for (const table of [rows.mta_reasons, rows.mta_compare, rows.mta_sources]) {
    assert.equal(sum(table, 'orders'), all.orders);
    assert.equal(sum(table, 'revenue'), all.revenue);
  }
  assert.equal(rows.mta_compare.find(row => row.comparison === 'No journey credit').orders, all.orders - eligible.orders);
  for (const model of ['first', 'linear', 'last']) {
    assert.equal(sum(rows.mta_models, model + '_conversions'), eligible.orders);
    assert.equal(sum(rows.mta_models, model + '_revenue'), rows.mta_model_totals[0].attributable_revenue);
  }
});

test('the visual breakdowns reconcile to their totals before formatting', () => {
  assert.equal(sum(rows.contributions, 'period_net_revenue'), rows.kpis[0].net_revenue);
  assert.equal(sum(rows.purchase_mix, 'net_revenue'), rows.kpis[0].net_revenue);
  assert.equal(sum(rows.geography, 'orders'), rows.geography_totals[0].orders);
  assert.equal(sum(rows.geography_states, 'orders'), rows.geography.find(row => row.country === 'US').orders);
  for (const platform of rows.paid_channel) {
    assert.equal(platform.platform_roas, platform.platform_revenue / platform.ad_spend);
    assert.equal(rows.paid_breakdown.find(row => row.name === platform.ad_platform).ad_spend, platform.ad_spend);
  }
  for (const product of rows.product) assert.equal(product.value_change, product.value / product.compare_value - 1);
});

test('creative spend and counts agree for ads, formats and launch weeks', () => {
  const [all, ...platforms] = rows.creative_coverage;
  assert.equal(all.ad_platform, 'All platforms');
  assert.deepEqual(platforms.map(r => r.ad_platform).sort(), [...new Set(rows.creatives.map(r => r.ad_platform))].sort());
  for (const field of ['ad_spend', 'unlinked_spend'])
    assert.equal(sum(platforms, field), all[field]);
  const total = rows.creative_totals[0];
  for (const parts of [rows.creatives, rows.creative_formats, rows.creative_launches]) {
    assert.equal(Math.round(parts.reduce((sum,row) => sum + row.ad_spend, 0)*100), Math.round(total.ad_spend*100));
  }
  assert.equal(total.creatives, rows.creatives.length);
});

test('period totals lead the business and advertising tables and reconcile with their daily rows', () => {
  for (const [records, key] of [[rows.business, 'net_revenue'], [rows.platform_periods, 'ad_spend']]) {
    const [total, ...days] = records;
    assert.equal(total.period, 'Selected period total');
    assert.equal(days.length, 28);
    assert.deepEqual(days.map(row => row.period), rows.trend.map(row => row.date).reverse());
    assert.equal(Math.round(total[key] * 100), days.reduce((sum, row) => sum + Math.round(row[key] * 100), 0));
  }
});

test('the compact period card preserves both baseline changes for every measure', () => {
  for (const [key, name] of Object.entries({net_revenue: 'Net revenue', summary_orders: 'Orders', ad_spend: 'Ad spend', mer: 'MER'})) {
    const compact = rows.comparison_measures.filter(row => row.measure_period.startsWith(name + ' · '));
    assert.deepEqual(compact.map(row => row.value_change), rows.comparison.map(row => row[key + '_change']));
    assert.deepEqual(compact.map(row => row.start_date), rows.comparison.map(row => row.start_date));
  }
});

test('new and repeat purchases reconcile in whole orders and integer cents at both grains', () => {
  const cents = value => Math.round(value * 100);
  assert.deepEqual(rows.purchase_mix.map(r => r.purchase_type),
    ['New-customer orders', 'Repeat-customer orders', 'Unclassified balance']);
  assert.equal(rows.purchase_mix[2].net_revenue_per_order, null);
  const [total, ...days] = rows.business;
  for (const row of rows.business) {
    assert.ok(Number.isInteger(row.new_orders) && Number.isInteger(row.repeat_orders));
    assert.equal(row.new_orders + row.repeat_orders, row.summary_orders);
    assert.equal(cents(row.new_revenue) + cents(row.repeat_revenue), cents(row.net_revenue));
  }
  for (const [segment, mix] of [['new', rows.purchase_mix[0]], ['repeat', rows.purchase_mix[1]]]) {
    const orders = segment + '_orders', revenue = segment + '_revenue';
    assert.equal(days.reduce((n, day) => n + day[orders], 0), total[orders]);
    assert.equal(days.reduce((n, day) => n + cents(day[revenue]), 0), cents(total[revenue]));
    assert.equal(total[orders], mix.summary_orders);
    assert.equal(total[revenue], mix.net_revenue);
    assert.equal(total[segment + '_revenue_per_order'], mix.net_revenue_per_order);
  }
  assert.equal(total.summary_orders, rows.kpis[0].summary_orders);
  assert.equal(total.net_revenue, rows.kpis[0].net_revenue);
});

test('the default retention view shows no segment and uses the same customers for curves and matrices', () => {
  assert.deepEqual(rows.retention_segments, []);
  for (const row of rows.retention) {
    const matrix = rows.retention_matrix.find(entry => entry.cohort === row.cohort);
    assert.equal(row.active_customers / row.cohort_size, row.cohort_rate);
    assert.equal(matrix['rate_month_' + row.month_age], row.cohort_rate);
    assert.equal(matrix['value_month_' + row.month_age], row.cohort_value);
  }
});

test('the paid trend reconciles to daily and platform spend in cents', () => {
  const cents = amount => Math.round(amount * 100);
  const sum = records => records.reduce((total, row) => total + cents(row.value), 0);
  for (const day of rows.platform_periods.slice(1)) {
    assert.equal(sum(rows.paid_trend.filter(row => row.period === day.period)), cents(day.ad_spend));
  }
  for (const platform of rows.paid_channel) {
    assert.equal(sum(rows.paid_trend.filter(row => row.ad_platform === platform.ad_platform)), cents(platform.ad_spend));
  }
});

test('commerce preview summaries reconcile with the queues and series they describe', () => {
  const sum = (records, key) => records.reduce((n, row) => n + row[key], 0);
  for (const [queue, histogram] of [[rows.fulfillment, rows.fulfillment_age], [rows.customer_service, rows.service_age]]) {
    assert.equal(sum(histogram, 'queue_records'), queue.length);
  }
  const [stock] = rows.inventory_totals;
  assert.equal(stock.available_units, sum(rows.inventory_locations, 'available_units'));
  assert.equal(stock.available_units, sum(rows.inventory, 'inventory_quantity_available'));
  assert.equal(stock.out_of_stock_positions, rows.inventory.filter(row => row.inventory_quantity_available <= 0).length);
  assert.equal(stock.eligible_positions, rows.inventory.length);
  const [movement] = rows.subscription_movement;
  assert.equal(movement.period_starts, sum(rows.subscriptions, 'subscriptions_new'));
  assert.equal(movement.period_cancellations, sum(rows.subscriptions, 'subscriptions_cancelled'));
  const {orders: comparable, returned, switched} = rows.journey_health.find(row => row.coverage === 'Comparable');
  const returns = rows.journey_paths.filter(path => path.opener === path.closer);
  assert.equal(sum(returns, 'multiple_channels'), returned);
  assert.equal(comparable - sum(returns, 'orders'), switched);
  // With two channels, every middle-only role belongs to a return to the other opener.
  for (const role of rows.channel_roles)
    assert.equal(role.assists, sum(returns.filter(path => path.opener !== role.channel), 'multiple_channels'));
  assert.equal(sum(rows.journey_evidence, 'orders'), sum(rows.journey_health, 'orders'));
  assert.equal(sum(rows.journey_paths, 'orders'), comparable);
  for (const model of ['first_credit', 'linear_credit', 'last_credit']) assert.equal(sum(rows.channel_roles, model), comparable);
  const orders = sum(rows.attribution, 'attributed_orders');
  for (const row of rows.attribution) assert.equal(row.share_of_orders_shown, row.attributed_orders / orders);
});

test('daily people and subscription balances reconcile across the whole preview period', () => {
  const days = rows.subscriptions;
  const people = rows.subscriber_movement.toReversed();
  assert.deepEqual(people.map(row => row.day), days.map(row => row.date));
  let subscriptions = rows.subscription_movement[0].opening_active;
  for (const [i, day] of days.entries()) {
    subscriptions += day.subscriptions_new - day.subscriptions_cancelled - day.subscriptions_cancelled_passive;
    assert.equal(subscriptions, day.subscriptions_active);
    const person = people[i];
    assert.ok(person.active_people > 0 && person.active_people <= subscriptions);
    if (i) assert.equal(person.active_people - people[i-1].active_people,
      person.first_time_people + person.returning_people - person.active_losses - person.passive_losses);
  }
  assert.equal(subscriptions, rows.subscription_movement[0].closing_active);
});

test('renewal risk distinguishes covered, short and unknown stock and uses the same observed positions', () => {
  assert.deepEqual(new Set(rows.renewal_stock.map(row => row.stock_status)),
    new Set(['Sufficient stock', 'Shortfall', 'Unknown · variant unmatched', 'Unknown · no eligible stock position']));
  for (const row of rows.renewal_stock) {
    const observed = rows.inventory.filter(position => position.product_title === row.product);
    const units = observed.length ? observed.reduce((n, p) => n + p.inventory_quantity_available, 0) : null;
    assert.equal(row.available_units, units);
    assert.equal(row.short_units, units === null ? null : Math.max(0, row.due_units - units));
  }
});

test('support breakdowns reconcile to the observed arrivals and closures in the preview', () => {
  const sum = (records, column) => records.reduce((n, row) => n + row[column], 0);
  assert.equal(sum(rows.service_quality,'closed_count'), sum(rows.closed_tickets,'closed_count'));
  assert.equal(sum(rows.first_reply,'opened_count'), sum(rows.ticket_arrivals,'tickets_received'));
});

test('campaign groups and same-age retention reconcile to the detail views', () => {
  for (const group of rows.paid_movement) {
    const detail = rows.paid_campaign.filter(row => row.review === group.review);
    assert.equal(group.campaign_count, detail.length);
    assert.equal(group.movement_spend, detail.reduce((total, row) => total + row.ad_spend, 0));
  }
  assert.equal(rows.paid_movement.reduce((n, group) => n + group.campaign_count, 0), rows.paid_campaign.length);
  for (const row of rows.retention_month_one) {
    const cohort = rows.retention_matrix.find(entry => entry.cohort === row.cohort);
    assert.equal(row.retention_rate, cohort.rate_month_1);
    assert.equal(row.gross_profit_lifetime_value, cohort.value_month_1);
  }
});
