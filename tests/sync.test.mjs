import test from 'node:test';
import assert from 'node:assert/strict';
import {compileCatalog} from '../src/catalog.mjs';
import {definitions, foundationSql} from '../src/foundation.mjs';
import {snapshot, makePlan} from '../src/snapshot.mjs';
import {applyPlan} from '../src/apply.mjs';
import {marker, stamp, prose, digest, dashboardContent} from '../src/ownership.mjs';
import {rows, tables, options, fakeMetabase, documented, foundationTables, paidRows} from './fixtures.mjs';
import {dashboards, presets, questions} from '../foundation/questions.mjs';
import {liveQuestions} from '../foundation/live.mjs';

const sql = foundationSql();
const define = (data = rows) => ({...definitions(compileCatalog(data, tables, options.dataset, documented(tables)), tables, sql, options), unsupported: []});
async function plan(api, definition) { return makePlan(definition, await snapshot(api, options, definition.nodes), options); }
const writes = calls => calls.filter(c => c.method !== 'GET');

const full = () => definitions(compileCatalog([...rows, ...paidRows], foundationTables, options.dataset, documented(foundationTables)), foundationTables, sql, options);

test('commerce comparisons bind the date picker to calendar days and keep the orders headline independent of signals', () => {
  const catalog = compileCatalog([...rows, ...paidRows], foundationTables, options.dataset, documented(foundationTables));
  function installed(sources) { return definitions(catalog, sources, sql, options).nodes; }
  const withoutSignalDate = foundationTables.map(table => table.name === 'fct_order_attribution_signals'
    ? {...table, fields: table.fields.filter(field => field.name !== 'order_processed_at_local_datetime')} : table);
  // Attribution reads the signals of the selected store-local days, so it needs their local datetime.
  assert.ok(!installed(withoutSignalDate).some(node => node.key === 'question:attribution'));
  const cards = installed(withoutSignalDate.filter(table => table.name !== 'fct_order_attribution_signals'));
  assert.ok(!cards.some(node => node.key === 'question:attribution'));
  for (const key of ['subscription_period_comparison','opening_active','shipping_speed']) {
    const native = cards.find(node => node.key === 'question:' + key).body(new Map()).dataset_query.native;
    assert.equal(native['template-tags'].date.alias, 'selected_calendar.date');
    assert.ok(native.query.includes(') selected_calendar'));
  }
  // The signup day is published by subscriptions and can differ from the dashboard time zone. The
  // list reads the UTC creation partitions around the selected days, then keeps the signup days.
  const list = cards.find(node => node.key === 'question:subscription_list').body(new Map()).dataset_query.native;
  const signups = foundationTables.find(t => t.name === 'obt_subscriptions').fields.find(f => f.name === 'subscription_created_date');
  assert.equal(list['template-tags'].date.dimension[1], signups.id);
  assert.equal(list['template-tags'].date.alias, 'selected_calendar.date');
  // The orders headline filters its own column, so it reads only the selected dates.
  const total = cards.find(node => node.key === 'question:eligible_order_total').body(new Map()).dataset_query.native;
  assert.equal(total['template-tags'].date.alias, undefined);
  assert.ok(!total.query.includes('selected_calendar'));
  // Shipping speed compares store-local creation days: its Date filter is typed by a DATE column.
  const speed = cards.find(node => node.key === 'question:shipping_speed').body(new Map()).dataset_query.native;
  const summaryDate = foundationTables.find(t => t.name === 'rpt_executive_summary_daily').fields.find(f => f.name === 'date');
  assert.equal(speed['template-tags'].date.dimension[1], summaryDate.id);
  assert.match(speed.query, /SAFE\.DATE\(order_created_at, roster_timezone\)/);
  assert.ok(!installed(foundationTables.map(table => table.name === 'rpt_executive_summary_daily'
    ? {...table, fields: table.fields.filter(field => field.name !== 'date')} : table)).some(node => node.key === 'question:shipping_speed'));
  // Attribution reads the signals' UTC partitions around the selected local days in one pass.
  const attribution = installed(foundationTables).find(node => node.key === 'question:attribution').body(new Map()).dataset_query.native;
  assert.equal(attribution['template-tags'].date.alias, 'selected_calendar.date');
  assert.equal(attribution.query.match(/\) selected_calendar WHERE \{\{date\}\}/g).length, 1);
  assert.ok(!installed(foundationTables).some(node => node.key === 'question:attribution_mix'), 'the attribution card runs one query');
});

test('questions that read signals for the selected local days filter shifts of their UTC partition day', () => {
  // Signals are partitioned by UTC processing month. A Date filter on the store-local day alone is
  // not a partition filter, so these questions bound DATE(order_processed_at) with the UTC days
  // around the selected local days (include/local_day_cover) in a single scan.
  const nodes = full().nodes;
  for (const key of ['attribution', 'assignment_summary', 'journey_evidence', 'journey_order', 'order_attribution']) {
    const query = nodes.find(node => node.key === 'question:' + key).body(new Map()).dataset_query.native.query;
    const reads = query.match(/FROM `[^`]+\.fct_order_attribution_signals`/g).length;
    assert.equal(reads, 1, key);
    assert.match(query, /WITH\(selected_calendar AS STRUCT\(DATE\(order_processed_at_local_datetime\) AS date\), \{\{date\}\}\)/, key);
    assert.match(query, /AND WITH\(source_date AS DATE\(order_processed_at\),[\s\S]*WITH\(selected_calendar AS STRUCT\(source_date AS date\), \{\{date\}\}\)\s+OR WITH\(selected_calendar AS STRUCT\(DATE_ADD\(source_date, INTERVAL 1 DAY\) AS date\), \{\{date\}\}\)\s+OR WITH\(selected_calendar AS STRUCT\(DATE_SUB\(source_date, INTERVAL 1 DAY\) AS date\), \{\{date\}\}\)/, key);
  }
});

const PREEXISTING = ['dashboard:summary', 'dashboard:performance', 'dashboard:stores', 'dashboard:paid', 'dashboard:creatives',
  'dashboard:product', 'dashboard:retention', 'dashboard:geography', 'dashboard:orders', 'dashboard:data', 'dashboard:start', 'dashboard:foundation'];

test('only source-state cards on the commerce dashboards hide when empty; dated cards and existing dashboards keep No results', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const hidden = [];
  for (const [key, id] of Object.entries(installed.ids).filter(([key]) => key.startsWith('dashboard:'))) {
    for (const placement of m.dashboards.get(id).dashcards) {
      if (!placement.visualization_settings?.['card.hide_empty']) continue;
      const card = m.cards.get(placement.card_id);
      assert.ok(!PREEXISTING.includes(key), `${key} must not hide ${card.name}`);
      assert.ok(!card.dataset_query.native['template-tags'].date, `${card.name} follows the Date filter, so empty means a quiet range`);
      hidden.push(card.name);
    }
  }
  assert.ok(hidden.includes('Currently open orders') && hidden.includes('Shopify updates through (UTC)'));
  assert.ok(!hidden.includes('Data availability by store'));
});

test('an upgrade from an install without commerce dashboards adds no hide-empty setting to the existing dashboards', async () => {
  const m = fakeMetabase();
  const commerce = new Set(['rpt_subscriptions_performance_daily', 'rpt_subscription_signup_cohort_retention', 'dim_subscriptions',
    'obt_subscription_charges', 'obt_subscriptions', 'rpt_shopify_order_fulfillment', 'rpt_fulfillment_backlog_daily',
    'obt_inventory_positions', 'obt_customer_support_tickets', 'obt_customer_support_ticket_messages', 'rpt_support_backlog_daily',
    'fct_order_attribution_signals', 'obt_purchase_journeys_with_mta_models']);
  const before = foundationTables.filter(table => !commerce.has(table.name));
  const initial = definitions(compileCatalog([...rows, ...paidRows], before, options.dataset, documented(before)), before, sql, options);
  const first = await applyPlan(m.api, initial, options, await plan(m.api, initial));
  const definition = full();
  const upgrade = await plan(m.api, definition);
  const counts = action => upgrade.actions.filter(a => a.action === action).length;
  assert.ok(counts('create') > 0 && counts('update') > 0 && counts('conflict') === 0 && counts('blocked') === 0);
  const installed = await applyPlan(m.api, definition, options, upgrade);
  for (const key of PREEXISTING) {
    assert.equal(installed.ids[key], first.ids[key], `${key} is updated in place`);
    for (const placement of m.dashboards.get(installed.ids[key])?.dashcards ?? []) {
      assert.ok(!placement.visualization_settings?.['card.hide_empty'], `${key} hides ${m.cards.get(placement.card_id).name}`);
    }
  }
});

test('the model comparison reads the dataset the dictionary documents its journeys in, or is reported not published', () => {
  const sources = tables => compileCatalog(rows, tables, options.dataset, documented(tables)).datasets;
  assert.equal(sources(foundationTables).get('obt_purchase_journeys_with_mta_models'), options.experimentalDataset);
  const card = full().nodes.find(node => node.key === 'question:model_comparison').body(new Map()).dataset_query.native.query;
  assert.ok(card.includes(`\`${options.experimentalDataset}.obt_purchase_journeys_with_mta_models\``));
  assert.ok(!card.includes(`${options.dataset}.obt_purchase_journeys_with_mta_models`));
  const absent = foundationTables.filter(table => table.name !== 'obt_purchase_journeys_with_mta_models');
  assert.equal(sources(absent).get('rpt_ad_attribution_performance_daily'), options.experimentalDataset);
  assert.equal(sources(absent).has('obt_purchase_journeys_with_mta_models'), false);
  // Synced metadata can linger while only the creative report remains published.
  const stale = definitions(compileCatalog([...rows, ...paidRows], foundationTables, options.dataset, documented(absent)), foundationTables, sql, options);
  const keys = new Set(stale.nodes.map(node => node.key));
  for (const key of ['model_comparison','journey_health','channel_roles','journey_paths','journey_evidence','journey_order'])
    assert.ok(!keys.has('question:' + key), key);
  for (const key of ['paid_attribution','attribution','order_attribution']) assert.ok(keys.has('question:' + key), key);
  const missing = definitions(compileCatalog([...rows, ...paidRows], absent, options.dataset, documented(absent)), absent, sql, options);
  assert.deepEqual(missing.unavailable.filter(item => item.name === 'All published journey credit'),
    [{name: 'All published journey credit', reason: 'Source table is not published in this warehouse.'}]);
  // Availability still lists it, so the attribution tab says it is not published and how to connect it.
  const coverage = missing.nodes.find(node => node.key === 'question:attribution_source_coverage').body(new Map()).dataset_query.native.query;
  assert.match(coverage, /STRUCT\('obt_purchase_journeys_with_mta_models' AS table_name, '[a-z0-9_]+' AS dataset_name, 'Customer journeys' AS report_data/);
});

test('independent experimental sources keep their own dataset and availability', () => {
  const ads = 'rpt_ad_attribution_performance_daily';
  const journeys = 'obt_purchase_journeys_with_mta_models';
  const split = foundationTables.map(table => table.name === ads ? {...table, schema: 'ads_dataset'} : table);
  const install = dictionary => {
    const catalog = compileCatalog([...rows, ...paidRows], split, options.dataset, dictionary);
    const {nodes} = definitions(catalog, split, sql, options);
    return key => nodes.find(n => n.key === 'question:' + key)?.body(new Map()).dataset_query.native.query;
  };
  const query = install(documented(split));
  assert.ok(query('paid_attribution')?.includes('ads_dataset.' + ads));
  for (const key of ['model_comparison', 'journey_health', 'journey_evidence'])
    assert.ok(query(key)?.includes(options.experimentalDataset + '.' + journeys), key);
  for (const key of ['module_availability', 'attribution_source_coverage']) {
    assert.ok(query(key).includes("'" + ads + "' AS table_name, 'ads_dataset' AS dataset_name"));
    assert.ok(query(key).includes("'" + journeys + "' AS table_name, '" + options.experimentalDataset + "' AS dataset_name"));
  }
  const ambiguous = install([...documented(split), ...documented(foundationTables.filter(t => t.name === ads))]);
  assert.equal(ambiguous('paid_attribution'), undefined);
  assert.ok(ambiguous('journey_health'));
  assert.ok(ambiguous('attribution_source_coverage').includes("'" + ads + "' AS table_name, CAST(NULL AS STRING) AS dataset_name"));
});

test('missing evidence detail fields disable both drilldowns without losing aggregates', () => {
  const tables = foundationTables.map(t => t.name === 'fct_order_attribution_signals'
    ? {...t, fields: t.fields.filter(f => f.name !== 'sm_utm_medium')} : t);
  const catalog = compileCatalog([...rows, ...paidRows], tables, options.dataset, documented(tables));
  const keys = new Set(definitions(catalog, tables, sql, options).nodes.map(n => n.key));
  for (const name of ['order_attribution', 'journey_order']) assert.ok(!keys.has('question:' + name), name);
  for (const name of ['attribution', 'journey_evidence', 'channel_roles']) assert.ok(keys.has('question:' + name), name);
});

test('the billing totals and queue both need every column their shared billing states read', () => {
  const absent = foundationTables.map(table => table.name !== 'obt_subscription_charges' ? table
    : {...table, fields: table.fields.filter(field => field.name !== 'charge_error_type')});
  const missing = definitions(compileCatalog([...rows, ...paidRows], absent, options.dataset, documented(absent)), absent, sql, options);
  const billing = ['Failed and scheduled charge totals', 'Current Recharge billing queue'];
  assert.deepEqual(missing.unavailable.filter(item => billing.includes(item.name)),
    billing.map(name => ({name, reason: 'obt_subscription_charges has no synced charge_error_type.'})));
});

test('availability lists every table a tab reads, and the Data tab every table any dashboard reads', () => {
  const nodes = full().nodes;
  const coverage = key => nodes.find(node => node.key === 'question:' + key).body(new Map()).dataset_query.native.query;
  const listed = text => [...text.matchAll(/STRUCT\('([a-z_]+)' AS table_name, '([a-z0-9_]+)' AS dataset_name/g)].map(m => [m[1], m[2]]);
  const fulfillment = listed(coverage('fulfillment_source_coverage'));
  assert.deepEqual(fulfillment.map(([name]) => name).sort(), ['rpt_fulfillment_backlog_daily', 'rpt_shopify_order_fulfillment']);
  const all = listed(coverage('module_availability'));
  for (const question of questions.filter(q => q.coverageTables)) {
    for (const name of question.coverageTables) assert.ok(all.some(([table]) => table === name), `${name} is on the Data tab`);
  }
  assert.deepEqual(all.find(([name]) => name === 'obt_purchase_journeys_with_mta_models'), ['obt_purchase_journeys_with_mta_models', options.experimentalDataset]);
  assert.deepEqual(all.find(([name]) => name === 'obt_orders'), ['obt_orders', options.dataset]);
  assert.ok(!/Connect (attribution|support message) data/.test(coverage('module_availability')));
});

test('subscription calendars keep valid source zones when roster columns are unavailable', () => {
  const sources = foundationTables.map(table => table.name === 'dim_stores'
    ? {...table, fields: table.fields.filter(field => field.name !== 'store_timezone')} : table);
  const catalog = compileCatalog([...rows, ...paidRows], sources, options.dataset, documented(sources));
  for (const key of ['billing_queue','first_renewal','subscriber_cohorts','cohort_value','renewal_stock']) {
    const card = definitions(catalog, sources, sql, options).nodes.find(node => node.key === 'question:' + key);
    const native = card.body(new Map()).dataset_query.native.query;
    assert.match(native,/SAFE\.DATE\(CURRENT_TIMESTAMP\(\), reporting_timezone\)/);
    assert.ok(!native.includes('.dim_stores`') && !native.includes('STORE_LOCAL_TODAY'));
  }
});

test('comparison numbers use their own value for the empty state and preserve shared metrics and filters', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const fields = {kpis: 'net_revenue', kpi_orders: 'summary_orders', kpi_spend: 'ad_spend',
    kpi_mer: 'mer', kpi_order_value: 'net_revenue_per_summary_order', kpi_sessions: 'sessions',
    product_totals: 'net_revenue', product_units: 'units', geography_totals: 'net_revenue',
    geography_orders_total: 'orders', geography_coverage: 'mapped_coverage'};
  for (const [key, column] of Object.entries(fields)) {
    const card = m.cards.get(installed.ids[`question:${key}`]);
    assert.equal(card.visualization_settings['scalar.field'], column);
    assert.ok(card.dataset_query.native.query.endsWith(`WHERE number_card.\`${column}\` IS NOT NULL\n`));
    assert.equal(card.dataset_query.native['template-tags'].store.required, true);
    if (key === 'kpi_spend' || key === 'kpis') {
      // Net revenue has a separate dated comparison table to avoid a misleading single date.
      // A rise in ad spend is neither good nor bad, and Metabase colors every comparison,
      // so this card carries none: the value alone, as the App Starter shows it.
      assert.equal(card.display, 'scalar');
      assert.equal(card.visualization_settings['scalar.comparisons'], undefined);
    } else {
      assert.equal(card.display, 'smartscalar');
      assert.equal(card.visualization_settings['scalar.comparisons'][0].column, `compare_${column}`);
    }
  }
  const revenue = m.cards.get(installed.ids['question:kpis']);
  assert.match(revenue.dataset_query.native.query, /SAFE_DIVIDE\(\{\{snippet: SM /);
  for (const prefix of ['compare_', 'compare2_']) {
    assert.ok(revenue.dataset_query.native.query.includes(`AS ${prefix}net_revenue_per_summary_order`));
  }
  const trend = m.cards.get(installed.ids['question:trend_order_value']);
  assert.ok(!trend.dataset_query.native.query.includes('number_card'), 'line charts must keep null gaps and comparison-only dates');
  const stable = await plan(m.api, definition);
  assert.ok(stable.actions.every(a => a.action === 'unchanged'));
});

test('the full foundation reuses questions and maps only each question\'s actual filters', async () => {
  const m = fakeMetabase();
  const definition = full();
  assert.deepEqual(definition.unavailable.map(item => item.name),
    [...liveQuestions.map(question => question.name), 'SourceMedium Today (Live)']);
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const dashboard = m.dashboards.get(installed.ids['dashboard:foundation']);
  // The commerce tabs follow the summary, so they show in the tab bar at desktop width.
  assert.deepEqual(dashboard.tabs.map(t => t.name), ['Overview', 'Business review', 'Subscriptions', 'Fulfillment', 'Inventory', 'Customer service',
    'Attribution', 'Attribution health', 'Model analysis', 'Ad creatives', 'Performance tables', 'All stores', 'Paid marketing', 'Creatives', 'Products', 'Retention', 'Geography', 'Orders', 'Data']);
  const placed = dashboards().filter(d => d.combined !== false && d.key !== 'dashboard:live').flatMap(d => d.cards).length;
  assert.equal(dashboard.dashcards.length, placed);
  assert.equal(new Set(dashboard.dashcards.map(c => c.card_id)).size, placed);
  for (const placement of dashboard.dashcards) {
    const card = m.cards.get(placement.card_id);
    const tags = card.dataset_query.native['template-tags'];
    // Today is no dashboard's filter: a dashboard card takes its default.
    const tagIds = Object.keys(tags).filter(id => !id.startsWith('snippet:') && id !== 'today');
    assert.deepEqual(placement.parameter_mappings.map(p => p.parameter_id).sort(), tagIds.sort());
    for (const mapping of placement.parameter_mappings) {
      assert.equal(mapping.card_id, card.id);
      assert.deepEqual(mapping.target, [tags[mapping.parameter_id].type === 'dimension' ? 'dimension' : 'variable', ['template-tag', mapping.parameter_id]]);
    }
    assert.ok([...m.dashboards.values()].some(d => d.id !== dashboard.id && d.dashcards.some(c => c.card_id === card.id)));
  }
  const original = structuredClone(dashboard);
  const again = await plan(m.api, definition);
  assert.ok(again.actions.every(a => a.action === 'unchanged'));
  const start = m.calls.length;
  await applyPlan(m.api, definition, options, again);
  assert.equal(writes(m.calls.slice(start)).length, 0);
  assert.deepEqual(m.dashboards.get(dashboard.id), original);
});

test('clicks set filters on the same dashboard, or open another dashboard with its filters set', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const click = (dashboard, question, column) => m.dashboards.get(installed.ids[dashboard]).dashcards
    .find(c => c.card_id === installed.ids[`question:${question}`]).visualization_settings.column_settings[JSON.stringify(['name', column])].click_behavior;
  const set = (id, column) => ({id, source: {type: 'column', id: column, name: column}, target: {type: 'parameter', id}});
  const carry = (id, name) => ({id, source: {type: 'parameter', id, name}, target: {type: 'parameter', id}});
  assert.deepEqual(click('dashboard:geography', 'geography_regions', 'region'),
    {type: 'crossfilter', parameterMapping: {country: set('country', 'country'), region: set('region', 'region')}});
  for (const key of ['dashboard:foundation','dashboard:attribution'])
    assert.deepEqual(click(key, 'journey_evidence', 'primary_label'),
      {type: 'crossfilter', parameterMapping: {journey_example: set('journey_example', 'order_key')}});
  assert.deepEqual(click('dashboard:orders', 'orders', 'order_name'), {type: 'crossfilter', parameterMapping: {order: set('order', 'order_key')}});
  // A store opens its executive summary for the dates, channel and comparisons in view.
  for (const dashboard of ['dashboard:stores', 'dashboard:foundation']) {
    assert.deepEqual(click(dashboard, 'stores', 'store_name'),
      {type: 'link', linkType: 'dashboard', targetId: installed.ids['dashboard:summary'], parameterMapping: {store: set('store', 'store_id'),
        date: carry('date', 'Date'), channel: carry('channel', 'Channel'), compare: carry('compare', 'Compare with'),
        compare2: carry('compare2', 'Second comparison')}});
  }
  // A campaign selects that campaign exactly, on its own platform; a name search would also match its namesakes.
  for (const dashboard of ['dashboard:paid', 'dashboard:foundation']) {
    assert.deepEqual(click(dashboard, 'paid_campaign', 'campaign_name'), {type: 'crossfilter',
      parameterMapping: {campaign_id: set('campaign_id', 'ad_campaign_id'), ad_platform: set('ad_platform', 'source_system')}});
  }
  for (const dashboard of ['dashboard:creatives', 'dashboard:foundation']) {
    assert.deepEqual(click(dashboard, 'creatives', 'creative_title'),
      {type: 'crossfilter', parameterMapping: {asset_creative: set('asset_creative', 'creative_key')}});
  }
  // A filter the dashboard does not have is left out of the click.
  const paid = definition.nodes.find(n => n.key === 'dashboard:paid');
  assert.ok(paid.layout.parameters.some(p => p.id === 'campaign'));
});

// Metabase on a Postgres application database returns a dashboard's cards in storage order,
// which changes when it rewrites the rows, as saving a card on the dashboard does. Seen on the
// public demo on 2026-10-25: an upgrade stopped with "Content changed during apply", or
// stamped a read that a later one reordered and planned the next refresh as a customer edit.
test('dashboard cards read back in another order are never a change or a customer edit', async () => {
  const m = fakeMetabase(); m.reorderDashcards(true);
  const initial = define();
  await applyPlan(m.api, initial, options, await plan(m.api, initial));
  assert.ok((await plan(m.api, initial)).actions.every(a => a.action === 'unchanged'));
  const expanded = full();
  const upgrade = await plan(m.api, expanded);
  assert.ok(upgrade.actions.some(a => a.key === 'dashboard:foundation' && a.action === 'update'));
  await applyPlan(m.api, expanded, options, upgrade);
  for (let i = 0; i < 2; i++) assert.ok((await plan(m.api, expanded)).actions.every(a => a.action === 'unchanged'));
});

test('an install recorded with cards in Metabase\'s order still plans unchanged', async () => {
  const m = fakeMetabase(); const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const dashboard = m.dashboards.get(installed.ids['dashboard:foundation']);
  const saved = marker(dashboard.description);
  // Recorded in creation order, then stored in another: the earlier release's demo install.
  const created = digest(dashboardContent(dashboard, {stored: true}));
  dashboard.dashcards.reverse();
  assert.notEqual(created, digest(dashboardContent(dashboard)), 'the fixture must differ only in order');
  for (const content of [created, digest(dashboardContent(dashboard, {stored: true}))]) {
    dashboard.description = stamp(dashboard.description, {...saved, content});
    assert.ok((await plan(m.api, definition)).actions.every(a => a.action === 'unchanged'));
  }
});

test('a stale ownership record on a dashboard that matches its definition is refreshed; an edit is preserved', async () => {
  const m = fakeMetabase(); const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const dashboard = m.dashboards.get(installed.ids['dashboard:foundation']);
  const stale = description => stamp(description, {...marker(description), content: '0'.repeat(64)});
  dashboard.description = stale(dashboard.description);
  const refresh = await plan(m.api, definition);
  assert.deepEqual(refresh.actions.filter(a => a.action !== 'unchanged').map(a => [a.key, a.action, a.reason]),
    [['dashboard:foundation', 'update', 'Content matches the definition; its ownership record is refreshed.']]);
  await applyPlan(m.api, definition, options, refresh);
  assert.ok((await plan(m.api, definition)).actions.every(a => a.action === 'unchanged'));
  // A customer who moves a card keeps the move, with or without a current record. The move
  // goes through Metabase's API, as the editor's does, so it leaves a revision.
  const current = structuredClone(m.dashboards.get(dashboard.id));
  await m.api('PUT', `/api/dashboard/${dashboard.id}`, {dashcards: current.dashcards.map((c, i) => i === 0 ? {...c, row: c.row + 1} : c)});
  assert.equal((await plan(m.api, definition)).actions.find(a => a.key === 'dashboard:foundation').action, 'conflict');
  const moved = m.dashboards.get(dashboard.id);
  moved.description = stale(moved.description);
  assert.equal((await plan(m.api, definition)).actions.find(a => a.key === 'dashboard:foundation').action, 'conflict');
});

test('Start here is its own dashboard and opens each preset\'s dashboard with its filters, leaving out what is unavailable', async () => {
  // The IDs are shared with the App Starter's presets (smstack specs/26q4/template-reports-spec.md §6.1).
  assert.deepEqual(presets.map(p => p.id), ['weekly-review', 'monthly-review', 'channel-contribution', 'operating-scorecard',
    'store-portfolio', 'paid-efficiency', 'creative-spend', 'creative-formats', 'product-gainers', 'product-profit',
    'refund-concentration', 'cohort-health', 'geography-mix', 'subscription-health', 'inventory-priorities', 'fulfillment-queue', 'support-queue', 'attribution-mix']);
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const order = definition.nodes.filter(n => n.kind === 'dashboard').map(n => n.key);
  const keyOf = id => Object.entries(installed.ids).find(([key, value]) => key.startsWith('dashboard:') && value === id)[0];
  const start = m.dashboards.get(installed.ids['dashboard:start']);
  assert.deepEqual(start.parameters, [], 'presets take no filters of their own');
  const opened = [];
  for (const placement of start.dashcards) {
    const links = Object.entries(placement.visualization_settings.column_settings);
    assert.deepEqual(links.map(([column]) => column), [JSON.stringify(['name', 'preset'])], 'the preset name is the link');
    const link = links[0][1].click_behavior;
    assert.equal(link.type, 'link');
    const key = keyOf(link.targetId);
    assert.ok(order.indexOf(key) < order.indexOf('dashboard:start'), `${key} is installed before the links to it`);
    // Every filter a preset sets is the destination's, so none is dropped; a destination its presets
    // leave at its defaults is still opened (Retention, Geography, All stores).
    const set = presets.find(p => p.dashboard === key).set;
    assert.deepEqual(Object.keys(link.parameterMapping).sort(), Object.keys(set).sort(), key);
    const parameters = m.dashboards.get(link.targetId).parameters.map(p => p.id);
    for (const [id, mapping] of Object.entries(link.parameterMapping)) {
      assert.ok(parameters.includes(id), `${key} has ${id}`);
      assert.deepEqual(mapping.source, {type: 'column', id: `set_${id}`, name: `set_${id}`});
    }
    opened.push(key);
  }
  assert.deepEqual(opened.sort(), [...new Set(presets.map(p => p.dashboard))].sort());
  // Not a tab of the foundation: its public link (the public demo) does not follow links to dashboards.
  const foundation = m.dashboards.get(installed.ids['dashboard:foundation']);
  assert.ok(!foundation.tabs.some(t => t.name === 'Start here'));
  assert.ok(!foundation.dashcards.some(c => start.dashcards.some(s => s.card_id === c.card_id)));
  // Without the ad report, cohorts, order lines, orders or store roster, only the summary's and
  // performance tables' presets remain.
  const partial = define().nodes.find(n => n.key === 'dashboard:start');
  assert.deepEqual(partial.layout.cards.map(c => c.key), ['question:start_summary', 'question:start_performance']);
});

test('missing worklist and channel fields leave independently usable commerce cards installed', () => {
  const partial = foundationTables.map(table => {
    const unused = {obt_inventory_positions: 'sku', rpt_subscriptions_performance_daily: 'sm_channel'}[table.name];
    return unused ? {...table, fields: table.fields.filter(field => field.name !== unused)} : table;
  });
  const catalog = compileCatalog(rows, partial, options.dataset, documented(partial));
  const {nodes} = definitions(catalog, partial, sql, options);
  const cards = key => nodes.find(node => node.key === 'dashboard:' + key).layout.cards.map(card => card.key);
  const inventory = cards('inventory');
  assert.ok(!inventory.includes('question:inventory'));
  for (const key of ['inventory_totals', 'inventory_locations', 'stock_positions']) {
    assert.ok(inventory.includes('question:' + key), key);
  }
  assert.ok(cards('subscriptions').includes('question:subscriptions'));
});

test('unavailable optional sources leave out only their cards and empty tabs', async () => {
  const m = fakeMetabase(); const definition = define();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const dashboard = m.dashboards.get(installed.ids['dashboard:foundation']);
  assert.deepEqual(dashboard.tabs.map(t => t.name), ['Overview', 'Business review', 'Performance tables']);
  assert.ok(!dashboard.dashcards.some(c => c.card_id === installed.ids['question:store_context']));
  assert.ok(definition.unavailable.some(item => item.name === 'Stores · revenue vs first comparison' && /dim_stores/.test(item.reason)));
  assert.ok(definition.unavailable.some(item => item.name === 'Reporting context' && /not synced/.test(item.reason)));
  assert.ok(definition.unavailable.some(item => item.name === 'SourceMedium paid marketing'));
  const performance = m.dashboards.get(installed.ids['dashboard:performance']);
  assert.equal(performance.dashcards.length, 3, 'the platform table needs the ad report');
  const empty = definitions({models: [], metrics: [], unavailable: []}, [], sql, options);
  assert.ok(!empty.nodes.some(n => n.key === 'dashboard:foundation'));
});

// The hosted provisioner's contract installs nothing on the Overview without its source.
test('a tab left without reports installs no data availability question', () => {
  const coverage = new Set(questions.filter(question => question.coverageTables).map(question => 'question:' + question.key));
  const installedWith = sources => definitions(compileCatalog([...rows, ...paidRows], sources, options.dataset, documented(sources)),
    sources, sql, options).nodes;
  assert.ok(installedWith(foundationTables).some(node => node.key === 'question:summary_tab_0_source_coverage'));
  const nodes = installedWith(foundationTables.filter(table => table.name !== 'rpt_executive_summary_daily'));
  assert.ok(!nodes.some(node => node.key === 'question:summary_tab_0_source_coverage'));
  const placed = new Set(nodes.filter(node => node.kind === 'dashboard').flatMap(node => node.layout.cards.map(card => card.key)));
  assert.deepEqual(nodes.filter(node => coverage.has(node.key) && !placed.has(node.key)).map(node => node.key), []);
});

test('adding optional foundation tabs preserves existing dashboard, tab and placement IDs', async () => {
  const m = fakeMetabase(); const initial = define();
  const installed = await applyPlan(m.api, initial, options, await plan(m.api, initial));
  const original = structuredClone(m.dashboards.get(installed.ids['dashboard:foundation']));
  const expanded = full();
  await applyPlan(m.api, expanded, options, await plan(m.api, expanded));
  const dashboard = m.dashboards.get(original.id);
  for (const tab of original.tabs) assert.equal(dashboard.tabs.find(t => t.name === tab.name).id, tab.id);
  for (const placement of original.dashcards) assert.equal(dashboard.dashcards.find(c => c.card_id === placement.card_id).id, placement.id);
  assert.ok((await plan(m.api, expanded)).actions.every(a => a.action === 'unchanged'));
});

test('dictionary-only models install and refresh independently of supported metrics, preserving existing IDs', async () => {
  const m = fakeMetabase();
  await applyPlan(m.api, define(), options, await plan(m.api, define()));
  const original = m.cards.get([...m.cards.values()].find(c => marker(c.description)?.key === `model:${tables[0].name}`).id);
  const extra = {id: 77, name: 'dim_customers', schema: options.dataset,
    fields: [{id: 771, name: 'customer_id', base_type: 'type/Text'}]};
  const all = [...tables, extra];
  const dictionary = documented(all);
  const expanded = () => definitions(compileCatalog(rows, all, options.dataset, dictionary), all, sql, options);
  const reviewed = await plan(m.api, expanded());
  assert.equal(reviewed.actions.find(a => a.key === 'model:dim_customers').action, 'create');
  await applyPlan(m.api, expanded(), options, reviewed);
  assert.equal(m.cards.get(original.id).id, original.id);
  const installed = [...m.cards.values()].find(c => marker(c.description)?.key === 'model:dim_customers');
  const again = await plan(m.api, expanded());
  assert.ok(again.actions.every(a => a.action === 'unchanged'));
  dictionary[1].columns[0].column_description = 'Canonical customer identity.';
  const refresh = await plan(m.api, expanded());
  assert.deepEqual(refresh.actions.filter(a => a.action !== 'unchanged').map(a => a.key), ['model:dim_customers']);
  await applyPlan(m.api, expanded(), options, refresh);
  assert.equal([...m.cards.values()].find(c => marker(c.description)?.key === 'model:dim_customers').id, installed.id);
  assert.equal(m.cards.get(installed.id).result_metadata[0].description, 'Canonical customer identity.');
});

test('first install and second apply are idempotent; customer content is untouched', async () => {
  const m = fakeMetabase(); const definition = define();
  m.cards.set(6, {id: 6, name: 'Customer question', description: null, type: 'question'});
  // Customer look-alikes carry managed names but no ownership line.
  m.cards.set(7, {id: 7, name: 'Executive summary KPIs', description: null, type: 'question', collection_id: 3});
  m.dashboards.set(8, {id: 8, name: 'SourceMedium executive summary', description: null, collection_id: 3});
  const before = structuredClone([m.cards.get(6), m.cards.get(7), m.dashboards.get(8)]);
  const reviewed = await plan(m.api, definition);
  assert.equal(writes(m.calls).length, 0);
  assert.ok(reviewed.actions.every(a => a.action === 'create'));
  await applyPlan(m.api, definition, options, reviewed);
  assert.deepEqual([m.cards.get(6), m.cards.get(7), m.dashboards.get(8)], before);
  const again = await plan(m.api, definition);
  assert.ok(again.actions.every(a => a.action === 'unchanged'));
  const start = m.calls.length;
  await applyPlan(m.api, definition, options, again);
  assert.equal(writes(m.calls.slice(start)).length, 0);
});

test('catalog changes update the existing metric, preserving its ID and its consumers', async () => {
  const m = fakeMetabase(); const definition = define();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const id = installed.ids['metric:order_net_revenue_summary'];
  const next = define(rows.map(r => r.metric_name === 'order_net_revenue_summary' ? {...r, calculation: 'SUM(order_gross_revenue)'} : r));
  const reviewed = await plan(m.api, next);
  assert.equal(reviewed.actions.find(a => a.key === 'metric:order_net_revenue_summary').action, 'update');
  const applied = await applyPlan(m.api, next, options, reviewed);
  assert.equal(applied.ids['metric:order_net_revenue_summary'], id);
  assert.equal(applied.ids['question:kpis'], installed.ids['question:kpis']);
  assert.equal(m.cards.get(id).dataset_query.query.aggregation[0][1][1], 8);
  assert.ok(m.snippets.get(applied.ids['snippet:marketing_efficiency_ratio_summary']).content.includes('order_gross_revenue'));
});

test('metric dimension changes participate in review and refresh without replacing the metric', async () => {
  const m = fakeMetabase(); const d = define();
  const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
  const key = 'metric:order_net_revenue_summary'; const id = installed.ids[key];
  const next = {...d, nodes: d.nodes.map(n => n.key === key ? {...n, dimensions: ['date', 'sm_store_id']} : n)};
  const reviewed = await plan(m.api, next);
  const action = reviewed.actions.find(a => a.key === key);
  assert.equal(action.action, 'update');
  assert.deepEqual(action.changes.map(c => c.field), ['dimensions']);
  const result = await applyPlan(m.api, next, options, reviewed);
  assert.equal(result.ids[key], id);
  assert.deepEqual(m.dimensions.get(id).map(d => d.name), ['date', 'sm_store_id']);
  assert.ok((await plan(m.api, next)).actions.every(a => a.action === 'unchanged'));
});

test('customer edits, moved cards, removed markers and archived cards are protected', async () => {
  for (const edit of [c => {c.name = 'My custom name';}, c => {c.collection_id = 99;},
    c => {c.description = 'My custom description';}, c => {c.archived = true;}, c => {c.type = 'question';}]) {
    const m = fakeMetabase(); const d = define();
    const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
    const id = installed.ids['metric:order_net_revenue_summary'];edit(m.cards.get(id));
    const before = structuredClone(m.cards.get(id));
    const reviewed = await plan(m.api, d);
    assert.equal(reviewed.actions.find(a => a.key === 'metric:order_net_revenue_summary').action, 'conflict');
    assert.equal(reviewed.actions.find(a => a.key === 'question:kpis').action, 'blocked');
    await applyPlan(m.api, d, options, reviewed);
    assert.deepEqual(m.cards.get(id), before);
  }
});

test('stale or tampered reviewed plans fail before the first write', async () => {
  const m = fakeMetabase(); const d = define();
  const reviewed = await plan(m.api, d);
  const changed = structuredClone(reviewed);changed.actions[0].action = 'unchanged';
  await assert.rejects(applyPlan(m.api, d, options, changed), /stale or modified/);
  assert.equal(writes(m.calls).length, 0);
  await applyPlan(m.api, d, options, reviewed);
  const next = await plan(m.api, d);
  m.cards.values().next().value.name = 'Edited after review';
  const start = m.calls.length;
  await assert.rejects(applyPlan(m.api, d, options, next), /stale or modified/);
  assert.equal(writes(m.calls.slice(start)).length, 0);
});

test('moving a managed dashboard is preserved when its source definitions change', async () => {
  const m = fakeMetabase(); const d = define();
  const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
  const id = installed.ids['dashboard:summary'];
  await m.api('PUT', `/api/dashboard/${id}`, {collection_id: 99});
  const before = structuredClone(m.dashboards.get(id));
  const next = {...d, nodes: d.nodes.map(n => n.key === 'dashboard:summary' ?
    {...n, layout: {...n.layout, name: 'Updated summary'}, body: ids => ({...n.body(ids), name: 'Updated summary'})} : n)};
  const reviewed = await plan(m.api, next);
  assert.equal(reviewed.actions.find(a => a.key === 'dashboard:summary').action, 'conflict');
  await applyPlan(m.api, next, options, reviewed);
  assert.deepEqual(m.dashboards.get(id), before);
});

test('archived dashboards and collections are preserved instead of recreated', async () => {
  for (const [key, store] of [['dashboard:summary', 'dashboards'], ['collection:foundation', 'collections']]) {
    const m = fakeMetabase(); const d = define();
    const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
    const id = installed.ids[key];
    m[store].get(id).archived = true;
    m[store].get(id).description = stamp(m[store].get(id).description, {...marker(m[store].get(id).description), pending: true});
    const before = structuredClone(m[store].get(id));
    const reviewed = await plan(m.api, d);
    assert.equal(reviewed.actions.find(a => a.key === key).action, 'conflict');
    const start = m.calls.length;
    await applyPlan(m.api, d, options, reviewed);
    assert.equal(writes(m.calls.slice(start)).length, 0);
    assert.deepEqual(m[store].get(id), before);
  }
});

test('an interrupted curation can resume, while changed pending definitions are protected', async () => {
  const m = fakeMetabase(); const d = define();
  let once = true;
  m.failWhen((method, path) => method === 'POST' && path.endsWith('/set-default') && once && !(once = false));
  await assert.rejects(applyPlan(m.api, d, options, await plan(m.api, d)), /transport failure/);
  const pending = [...m.cards.values()].find(c => marker(c.description)?.pending);
  assert.ok(pending);
  m.failWhen(null);
  const resume = await plan(m.api, d);
  assert.equal(resume.actions.find(a => a.id === pending.id).action, 'resume');
  await applyPlan(m.api, d, options, resume);
  assert.ok((await plan(m.api, d)).actions.every(a => a.action === 'unchanged'));
});

test('retired metrics are reported and preserved, and plan data excludes authentication', async () => {
  const m = fakeMetabase(); const d = define();
  const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
  const next = define(rows.filter(r => r.metric_name !== 'new_customer_order_count_summary'));
  const reviewed = await plan(m.api, next);
  assert.ok(reviewed.retained.includes('metric:new_customer_order_count_summary'));
  assert.ok(!JSON.stringify(reviewed).includes('test-secret-not-for-plans'));
  await applyPlan(m.api, next, options, reviewed);
  assert.ok(m.cards.has(installed.ids['metric:new_customer_order_count_summary']));
});

test('an apply interrupted after creating a card resumes it once Metabase has annotated its query', async () => {
  for (const interrupted of [card => card.type === 'model', card => card.dataset_query?.type === 'native']) {
    const m = fakeMetabase(); const d = define();
    let once = true;
    m.failWhen((method, path, body) => method === 'PUT' && /^\/api\/card\/\d+$/.test(path) &&
      body?.description?.includes('"pending":false') && interrupted(m.cards.get(Number(path.split('/')[3]))) && once && !(once = false));
    await assert.rejects(applyPlan(m.api, d, options, await plan(m.api, d)), /transport failure/);
    const pending = [...m.cards.values()].find(c => marker(c.description)?.pending);
    assert.ok(pending && interrupted(pending));
    m.failWhen(null);
    const resume = await plan(m.api, d);
    assert.equal(resume.actions.find(a => a.id === pending.id).action, 'resume');
    assert.ok(!resume.actions.some(a => ['conflict', 'blocked'].includes(a.action)));
    const applied = await applyPlan(m.api, d, options, resume);
    assert.equal(applied.ids[resume.actions.find(a => a.id === pending.id).key], pending.id);
    assert.ok((await plan(m.api, d)).actions.every(a => a.action === 'unchanged'));
    const names = [...m.cards.values()].map(c => c.name);
    assert.equal(new Set(names).size, names.length);
  }
});

test('a removed ownership line is reported instead of duplicating managed content', async () => {
  for (const [key, store] of [['metric:order_net_revenue_summary', 'cards'], ['dashboard:summary', 'dashboards'], ['collection:foundation', 'collections']]) {
    const m = fakeMetabase(); const d = define();
    const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
    const object = m[store].get(installed.ids[key]);
    object.description = prose(object.description) + ' Edited by the customer.';
    const sizes = [m.cards.size, m.dashboards.size, m.collections.size, m.snippets.size];
    const reviewed = await plan(m.api, d);
    assert.equal(reviewed.actions.find(a => a.key === key).action, 'conflict');
    assert.ok(!reviewed.actions.some(a => a.action === 'create'));
    await applyPlan(m.api, d, options, reviewed);
    assert.deepEqual([m.cards.size, m.dashboards.size, m.collections.size, m.snippets.size], sizes);
  }
});

test('the managed subcollection is refused as a target before any write', async () => {
  const m = fakeMetabase(); const d = define();
  const installed = await applyPlan(m.api, d, options, await plan(m.api, d));
  const start = m.calls.length;
  await assert.rejects(snapshot(m.api, {...options, collection: installed.ids['collection:foundation']}, d.nodes), /Use its parent collection ID/);
  assert.equal(writes(m.calls.slice(start)).length, 0);
});

test('a --store install requires one store in dashboards and questions while All stores stays grouped', async () => {
  assert.equal(options.store, 'store-a');
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const stores = m.cards.get(installed.ids['question:stores']);
  assert.deepEqual(Object.keys(stores.dataset_query.native['template-tags']).filter(id => !id.startsWith('snippet:')).sort(),
    ['channel', 'compare', 'compare2', 'date', 'today']);
  assert.ok(!m.dashboards.get(installed.ids['dashboard:stores']).parameters.some(p => p.id === 'store'));
  const foundation = m.dashboards.get(installed.ids['dashboard:foundation']);
  assert.deepEqual(foundation.parameters.find(p => p.id === 'store').default, ['store-a']);
  for (const dashboard of m.dashboards.values()) {
    const store = dashboard.parameters.find(p => p.id === 'store');
    if (!store) continue;
    assert.equal(store.required, true);
    assert.equal(store.isMultiSelect, false);
  }
  for (const card of m.cards.values()) {
    const native = card.dataset_query.native;
    const store = native?.['template-tags'].store;
    if (!store) continue;
    assert.equal(store.required, true);
    assert.equal(store.type, 'text');
    assert.equal(store.default, 'store-a');
    assert.doesNotMatch(native.query, /\[\[[^\]]*\{\{store\}\}/);
    // A scalar equality cannot turn into a multi-store IN predicate when run standalone.
    const predicates = [...native.query.matchAll(/`[^`]+`\.sm_store_id = \{\{store\}\}/g)];
    assert.equal(predicates.length, [...native.query.matchAll(/\{\{store\}\}/g)].length);
    assert.ok(predicates.length > 0);
  }
  const placement = foundation.dashcards.find(c => c.card_id === stores.id);
  assert.ok(!placement.parameter_mappings.some(p => p.parameter_id === 'store'));
  const kpis = foundation.dashcards.find(c => c.card_id === installed.ids['question:kpis']);
  assert.deepEqual(kpis.parameter_mappings.find(p => p.parameter_id === 'store').target,
    ['variable', ['template-tag', 'store']]);
});

test('a currency-checked install without --store retains optional multi-store field filters', () => {
  const unscoped = {...options, store: undefined};
  const definition = definitions(compileCatalog(rows, tables, options.dataset, documented(tables)), tables, sql, unscoped);
  const card = definition.nodes.find(n => n.key === 'question:kpis').body(new Map());
  assert.equal(card.dataset_query.native['template-tags'].store.type, 'dimension');
  assert.equal(card.dataset_query.native['template-tags'].store.required, false);
  assert.ok(card.dataset_query.native.query.includes('[[AND {{store}}]]'));
  const store = definition.nodes.find(n => n.key === 'dashboard:foundation').layout.parameters.find(p => p.id === 'store');
  assert.equal(store.required, undefined);
  assert.equal(store.default, undefined);
});

for (const [source, question, name] of [
  ['dim_data_dictionary', 'data_health', 'Latest published data by source'],
  ['obt_order_lines', 'product_totals', 'Product net revenue'],
]) {
  for (const state of ['missing', 'inactive']) {
    for (const scoped of [false, true]) {
      test(`${scoped ? 'scoped' : 'unscoped'} questions omit ${source} when its Store column is ${state}`, () => {
        const synced = foundationTables.map(table => table.name !== source ? table : {...table,
          fields: state === 'missing' ? table.fields.filter(field => field.name !== 'sm_store_id') :
            table.fields.map(field => field.name === 'sm_store_id' ? {...field, active: false} : field)});
        const target = {...options, store: scoped ? options.store : undefined};
        const definition = definitions(compileCatalog([...rows, ...paidRows], synced, target.dataset, documented(synced)),
          synced, sql, target);
        assert.ok(!definition.nodes.some(node => node.key === `question:${question}`));
        assert.ok(definition.unavailable.some(item => item.name === name && /filter columns/.test(item.reason)));
        assert.ok(definition.nodes.some(node => node.key === 'question:kpis'), 'unrelated sources remain available');
      });
    }
  }
}

test('a question naming an unknown filter is refused instead of running unfiltered', async () => {
  const {filtersIn} = await import('../src/filters.mjs');
  assert.throws(() => filtersIn('WHERE {{stoer}}', options), /Unknown foundation filter \{\{stoer\}\}/);
});

test('section filters show on their cards, and a filter other tabs read stays in the bar', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const inline = (dashboardKey, questionKey) => {
    const dashboard = m.dashboards.get(installed.ids[dashboardKey]);
    const placement = dashboard.dashcards.find(c => c.card_id === installed.ids[`question:${questionKey}`]);
    return [...(placement.inline_parameters ?? [])].sort();
  };
  for (const key of ['fulfillment', 'customer_service']) {
    const age = key === 'fulfillment' ? 'waiting' : 'ticket_waiting';
    for (const dashboard of ['dashboard:' + key, 'dashboard:foundation']) {
      assert.deepEqual(inline(dashboard, key).filter(id => id.endsWith('waiting')), [age]);
    }
  }
  for (const key of ['dashboard:attribution', 'dashboard:foundation']) {
    const dashboard = m.dashboards.get(installed.ids[key]);
    const counts = name => dashboard.dashcards.filter(card => card.card_id === installed.ids['question:' + name]).length;
    for (const name of ['attribution', 'assignment_summary', 'eligible_order_total']) assert.equal(counts(name), 1, name);
    assert.ok(installed.ids['question:assigned_share']);
    assert.equal(counts('assigned_share'), 0);
    const cohort = dashboard.dashcards.filter(card => card.parameter_mappings.some(mapping => mapping.parameter_id === 'journey_cohort'));
    assert.deepEqual(cohort.map(card => card.card_id).sort(), ['journey_health','channel_roles','journey_paths','journey_evidence','journey_order']
      .map(name => installed.ids['question:' + name]).sort());
    assert.ok(!dashboard.dashcards.some(card => card.inline_parameters?.includes('journey_cohort')));
    assert.deepEqual(inline(key, 'journey_paths'), ['journey_channel']);
    assert.deepEqual(inline(key, 'journey_order'), ['journey_example']);
  }
  // Order filters reach all Health and Model cards. Do not segment ad spend.
  for (const key of ['dashboard:mta', 'dashboard:foundation']) {
    const dashboard = m.dashboards.get(installed.ids[key]);
    const orders = ['mta_health', 'mta_reasons', 'mta_sources', 'mta_compare', 'mta_examples',
      'mta_model_totals', 'mta_attributable_revenue', 'mta_first_pie', 'mta_last_pie', 'mta_linear_pie', 'mta_depth', 'mta_models', 'mta_days']
      .map(name => installed.ids['question:' + name]).sort();
    for (const filter of ['renewals','purchase','subscription','cart','response','survey','referrer','landing','none','direct','unset']) {
      const cards = dashboard.dashcards.filter(card => card.parameter_mappings.some(mapping => mapping.parameter_id === 'mta_' + filter));
      assert.deepEqual(cards.map(card => card.card_id).sort(), orders, key + ' ' + filter);
    }
    assert.deepEqual(dashboard.parameters.find(parameter => parameter.id === 'mta_renewals')?.default, ['exclude'], key);
  }
  assert.deepEqual(inline('dashboard:attribution', 'paid_attribution'), ['ad', 'ad_platform', 'ad_set', 'campaign', 'campaign_id']);
  assert.deepEqual(inline('dashboard:foundation', 'paid_attribution'), []);
  assert.deepEqual(inline('dashboard:summary', 'trend'), ['trend_values']);
  assert.deepEqual(inline('dashboard:summary', 'business'), ['grain']);
  assert.deepEqual(inline('dashboard:paid', 'paid_trend'), ['grain', 'paid_metric']);
  for (const key of ['dashboard:retention', 'dashboard:foundation'])
    assert.deepEqual(inline(key, 'retention_month_one'), ['cohort_age']);
  for (const key of ['dashboard:paid', 'dashboard:foundation']) {
    const dashboard = m.dashboards.get(installed.ids[key]);
    const scope = question => dashboard.dashcards.find(c => c.card_id === installed.ids[`question:${question}`])
      .parameter_mappings.map(mapping => mapping.parameter_id).sort();
    assert.ok(scope('paid_campaign').includes('compare'));
    assert.deepEqual(scope('paid_movement'), scope('paid_campaign'));
  }
  assert.deepEqual(inline('dashboard:product', 'product'), ['product_group', 'product_rank', 'product_ranking']);
  assert.deepEqual(inline('dashboard:product', 'product_explorer'), ['product_search']);
  assert.deepEqual(inline('dashboard:orders', 'orders'), ['order_search', 'population']);
  assert.deepEqual(inline('dashboard:summary', 'kpis'), [], 'scope filters stay in the bar');
  // Period drives cards on Business review, Performance tables and Paid marketing, so in the
  // combined dashboard no single card may hold it.
  assert.deepEqual(inline('dashboard:foundation', 'business'), []);
  assert.deepEqual(inline('dashboard:foundation', 'paid_trend'), ['paid_metric']);
  assert.deepEqual(inline('dashboard:foundation', 'trend'), ['trend_values']);
  const combined = m.dashboards.get(installed.ids['dashboard:foundation']);
  assert.ok(combined.parameters.some(p => p.id === 'grain'), 'a filter shown on a card is still the dashboard\'s');
  const stable = await plan(m.api, definition);
  assert.ok(stable.actions.every(a => a.action === 'unchanged'));
});

test('a card without inline filters reads as it did before they existed', () => {
  const card = {card_id: 1, row: 0, col: 0, size_x: 4, size_y: 4, dashboard_tab_id: null, parameter_mappings: [], visualization_settings: {}};
  const before = dashboardContent({name: 'd', dashcards: [card]});
  assert.equal(digest(dashboardContent({name: 'd', dashcards: [{...card, inline_parameters: []}]})), digest(before));
  assert.notEqual(digest(dashboardContent({name: 'd', dashcards: [{...card, inline_parameters: ['grain']}]})), digest(before));
});

test('a dashboard Metabase rewrote without a revision updates; one edited through the API stays a conflict', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const summary = installed.ids['dashboard:summary'];
  const paid = installed.ids['dashboard:paid'];
  // Metabase rewrites stored content on its own (no revision): not a customer edit.
  m.rewriteSilently(summary, d => ({...d, dashcards: d.dashcards.map((c, i) => i === 0 ? {...c, visualization_settings: {...c.visualization_settings, 'card.title': null}} : c)}));
  // A person resizes a card in the editor: Metabase records a revision.
  const edited = structuredClone(m.dashboards.get(paid));
  await m.api('PUT', `/api/dashboard/${paid}`, {dashcards: edited.dashcards.map((c, i) => i === 0 ? {...c, size_y: c.size_y + 1} : c)});
  const next = await plan(m.api, definition);
  const action = key => next.actions.find(a => a.key === key);
  assert.equal(action('dashboard:summary').action, 'update');
  assert.match(action('dashboard:summary').reason, /Not edited since its last install/);
  assert.equal(action('dashboard:paid').action, 'conflict', 'an edit is never overwritten');
  await applyPlan(m.api, definition, options, next).catch(() => {});
  assert.equal((await plan(m.api, definition)).actions.find(a => a.key === 'dashboard:summary').action, 'unchanged');
});

test('the recorded revision, not who wrote one, clears a rewritten dashboard\'s conflict', async () => {
  const m = fakeMetabase();
  const definition = full();
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  // Metabase rewrites each one's stored content on its own, leaving no revision. What
  // separates them is the revision the installer recorded.
  const rewritten = key => {
    const id = installed.ids[key];
    m.rewriteSilently(id, d => ({...d, dashcards: d.dashcards.map((c, i) => i === 0 ?
      {...c, visualization_settings: {...c.visualization_settings, 'card.title': null}} : c)}));
    return id;
  };
  const recorded = rewritten('dashboard:summary');
  const described = rewritten('dashboard:paid');
  const movedThenDescribed = rewritten('dashboard:product');
  const unreadable = rewritten('dashboard:geography');
  const unrecorded = rewritten('dashboard:retention');
  // An install from a template that recorded no revision: its record cannot rule an edit out.
  const older = m.dashboards.get(unrecorded);
  const {revision: _dropped, ...withoutRevision} = marker(older.description);
  older.description = stamp(older.description, withoutRevision);
  // A customer rewords the description from its own account, keeping the ownership line: on
  // its own that revision must not mask the card this customer moved first.
  m.actAs(2);
  const moved = structuredClone(m.dashboards.get(described));
  await m.api('PUT', `/api/dashboard/${described}`, {dashcards: moved.dashcards.map((c, i) => i === 0 ? {...c, size_y: c.size_y + 1} : c)});
  await m.api('PUT', `/api/dashboard/${described}`, {description: `Ours now. ${m.dashboards.get(described).description}`});
  // The same two edits from the account the installer's API key acts as: the documented
  // customer-hosted setup is a customer admin's own key, and a description written last must
  // not mask the card move before it.
  m.actAs(1);
  const own = structuredClone(m.dashboards.get(movedThenDescribed));
  await m.api('PUT', `/api/dashboard/${movedThenDescribed}`, {dashcards: own.dashcards.map((c, i) => i === 0 ? {...c, size_y: c.size_y + 1} : c)});
  await m.api('PUT', `/api/dashboard/${movedThenDescribed}`, {description: `Ours too. ${m.dashboards.get(movedThenDescribed).description}`});
  // A Metabase that will not serve one dashboard's history keeps that conflict and plans.
  m.failWhen((method, path) => path.startsWith('/api/revision') && path.endsWith(`id=${unreadable}`));
  const next = await plan(m.api, definition);
  const action = key => next.actions.find(a => a.key === key);
  assert.equal(action('dashboard:summary').action, 'update');
  assert.match(action('dashboard:summary').reason, /Not edited since its last install/);
  assert.equal(recorded, installed.ids['dashboard:summary']);
  assert.equal(action('dashboard:paid').action, 'conflict', 'a description someone else wrote hides the edits before it');
  assert.equal(action('dashboard:product').action, 'conflict', 'a card move then a description edit from the installer\'s own account is an edit');
  assert.equal(action('dashboard:geography').action, 'conflict', 'an unreadable history keeps the conflict');
  assert.match(action('dashboard:geography').reason, /did not serve/);
  assert.equal(action('dashboard:retention').action, 'conflict', 'a record with no revision cannot rule an edit out');
  assert.match(action('dashboard:retention').reason, /recorded dashboard revisions/);
});

test('a rewritten dashboard stays unedited when the API key acts as another account', async () => {
  const m = fakeMetabase();
  const definition = full();
  // Installed by one account: a service account, a previous operator, or a key since rotated.
  const installed = await applyPlan(m.api, definition, options, await plan(m.api, definition));
  const summary = installed.ids['dashboard:summary'];
  m.rewriteSilently(summary, d => ({...d, dashcards: d.dashcards.map((c, i) => i === 0 ?
    {...c, visualization_settings: {...c.visualization_settings, 'card.title': null}} : c)}));
  // The key now acts as somebody else. Nothing about the dashboard changed, so neither does
  // the plan: an ownership record names a revision, not the account that wrote it.
  m.actAs(2);
  const next = await plan(m.api, definition);
  const action = next.actions.find(a => a.key === 'dashboard:summary');
  assert.equal(action.action, 'update');
  assert.match(action.reason, /Not edited since its last install/);
  await applyPlan(m.api, definition, options, next);
  assert.ok((await plan(m.api, definition)).actions.every(a => a.action === 'unchanged'));
  assert.ok(!m.calls.some(c => c.path === '/api/user/current'), 'the plan no longer reads the installer\'s identity');
});

test('a record from a template that recorded no revision heals on the next apply', async () => {
  const m = fakeMetabase();
  const initial = define();
  const installed = await applyPlan(m.api, initial, options, await plan(m.api, initial));
  const dashboard = m.dashboards.get(installed.ids['dashboard:foundation']);
  assert.ok(Number.isSafeInteger(marker(dashboard.description).revision), 'apply records the revision');
  const {revision: _dropped, ...withoutRevision} = marker(dashboard.description);
  dashboard.description = stamp(dashboard.description, withoutRevision);
  // Nothing consults revisions while the content still matches its record, so the older
  // install plans as it always did, and the upgrade that writes it records a revision.
  assert.ok((await plan(m.api, initial)).actions.every(a => a.action === 'unchanged'));
  const expanded = full();
  const upgrade = await plan(m.api, expanded);
  assert.equal(upgrade.actions.find(a => a.key === 'dashboard:foundation').action, 'update');
  await applyPlan(m.api, expanded, options, upgrade);
  for (const key of Object.keys(installed.ids).filter(k => k.startsWith('dashboard:'))) {
    assert.ok(Number.isSafeInteger(marker(m.dashboards.get(installed.ids[key]).description).revision), key);
  }
  assert.ok((await plan(m.api, expanded)).actions.every(a => a.action === 'unchanged'));
});


test('an inventory installed with a row per ad updates in place to a row per asset', async () => {
  // The question as installs before 2026-11-26 have it: one row per ad carrying each asset.
  const tail = sql.creative_assets.indexOf('-- The table has a row per ad');
  assert.ok(tail > 0);
  const perAd = {...sql, creative_assets: sql.creative_assets.slice(0, tail).replace('ad_id, asset_role', 'ad_id, ad_campaign_id, asset_role') +
    `SELECT store_id, ad_platform, creative_id, asset_role, image_url, video_url, asset_text, destination_url,
  asset_video_id, asset_id, ad_id, ad_campaign_id, asset_pinned_position, asset_performance_label, asset_status
FROM inventory
WHERE TRUE [[AND CONCAT(ad_platform, '/', creative_id) = {{asset_creative}}]]
ORDER BY store_id, ad_platform, creative_id, asset_role, sm_ad_creative_asset_key
LIMIT 500
`};
  const define = sqlFiles => definitions(compileCatalog([...rows, ...paidRows], foundationTables, options.dataset, documented(foundationTables)), foundationTables, sqlFiles, options);
  const m = fakeMetabase();
  const before = define(perAd);
  const installed = await applyPlan(m.api, before, options, await plan(m.api, before));
  const after = define(sql);
  const reviewed = await plan(m.api, after);
  assert.deepEqual(reviewed.actions.filter(a => a.action !== 'unchanged').map(a => [a.key, a.action]), [['question:creative_assets', 'update']]);
  const applied = await applyPlan(m.api, after, options, reviewed);
  const id = installed.ids['question:creative_assets'];
  assert.equal(applied.ids['question:creative_assets'], id);
  assert.match(m.cards.get(id).dataset_query.native.query, /COUNT\(DISTINCT ad_id\), 0\) AS ads,/);
  assert.equal(m.cards.get(id).visualization_settings.column_settings[JSON.stringify(['name', 'ads'])].column_title, 'Ads');
  // Both dashboards still filter the same card by the selected creative.
  for (const dashboard of ['dashboard:creatives', 'dashboard:foundation']) {
    const card = m.dashboards.get(applied.ids[dashboard]).dashcards.find(c => c.card_id === id);
    assert.ok(card.parameter_mappings.some(p => p.parameter_id === 'asset_creative' && p.target[1][1] === 'asset_creative'), dashboard);
  }
  assert.ok((await plan(m.api, after)).actions.every(a => a.action === 'unchanged'));
});

test('current creative inventory is optional and separate from dated performance', () => {
  const without = foundationTables.filter(t => t.name !== 'rpt_ad_creative_assets');
  const definition = definitions(compileCatalog([...rows, ...paidRows], without, options.dataset, documented(without)), without, sql, options);
  const creatives = definition.nodes.find(n => n.key === 'dashboard:creatives');
  assert.ok(creatives.layout.cards.some(c => c.key === 'question:creatives'));
  assert.ok(!creatives.layout.cards.some(c => c.key === 'question:creative_assets'));
  assert.ok(!creatives.layout.parameters.some(p => p.id === 'asset_creative'));
  assert.match(sql.creative_assets, /FROM `DATASET.rpt_ad_creative_assets`/);
  assert.doesNotMatch(sql.creative_assets, /(?:FROM|JOIN) `[^`]*rpt_ad_performance_daily|\{\{date\}\}|ad_spend/i);
  assert.match(sql.creative_assets, /\{\{store\}\}/);
});

test('the plan recommends the reporting time zone when Metabase resolves relative dates in another one', async () => {
  const definition = define();
  const withZone = (zone) => {
    const m = fakeMetabase();
    const api = async (method, path, body) => path === '/api/session/properties'
      ? {...await m.api(method, path, body), 'report-timezone-long': zone} : m.api(method, path, body);
    return api;
  };
  const planned = (zone, timeZone) => {
    const opts = {...options, timeZone};
    return snapshot(withZone(zone), opts, definition.nodes).then(state => makePlan(definition, state, opts));
  };
  const differing = await planned('UTC', 'America/New_York');
  assert.deepEqual(differing.settings.map(({name, current, recommended}) => ({name, current, recommended})),
    [{name: 'report-timezone', current: 'UTC', recommended: 'America/New_York'}]);
  assert.match(differing.settings[0].reason, /does not change global settings/);
  // An alias with the same clock, and no reporting store (the questions use UTC), need nothing.
  assert.equal((await planned('America/New_York', 'America/New_York')).settings, undefined);
  assert.equal((await planned('Etc/UTC', undefined)).settings, undefined);
  assert.equal((await planned('America/Toronto', 'America/New_York')).settings, undefined);
  // Unread (older engines), nothing to recommend; the advice never writes the setting.
  const m = fakeMetabase();
  assert.equal((await plan(m.api, definition)).settings, undefined);
  assert.ok(!m.calls.some(c => c.method !== 'GET' && c.path.startsWith('/api/setting')));
});
