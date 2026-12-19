import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LIVE_TABLE, liveReaders, liveQuestions} from '../foundation/live.mjs';
import {definitions, foundationSql} from '../src/foundation.mjs';
import {installedQuery} from '../src/content.mjs';
import {readLiveCapability} from '../src/http.mjs';
import {reportingMoney} from '../src/formats.mjs';
import {options, fakeMetabase, foundationTables} from './fixtures.mjs';
import {snapshot, makePlan} from '../src/snapshot.mjs';
import {applyPlan} from '../src/apply.mjs';
const tables = [{name: 'dim_stores', schema: options.dataset, fields: ['sm_store_id', 'store_name'].map((name, id) => ({name, id}))},
  {name: LIVE_TABLE, schema: options.dataset, fields: liveReaders.columns.map((field, id) => ({...field, id}))}];
const catalog = {models: [], metrics: [], unavailable: []};
test('Live cards bind the contract readers over the selected stores, with no formula of their own', () => {
  const sql = foundationSql();
  const built = definitions(catalog, tables, sql, {...options, live: {ready: true}});
  for (const question of liveQuestions) {
    const node = built.nodes.find(n => n.key === 'question:' + question.key);
    assert.ok(node, question.key);
    const card = node.body();
    assert.ok(!card.dataset_query.native.query.includes('${'), question.key);
    assert.match(card.dataset_query.native.query, /dim_stores`\.sm_store_id = \{\{store\}\}/);
    assert.equal(card.dataset_query.native['template-tags'].store.required, true);
    // Every card reads the delivered table through the store roster, and nothing else Live.
    assert.match(sql[question.key], new RegExp(`${LIVE_TABLE}\` WHERE sm_store_id IN \\(SELECT sm_store_id FROM roster\\)`));
    assert.ok(!/rpt_live_(status|orders_hourly|sessions_hourly|ad_performance_daily)/.test(sql[question.key]), question.key);
  }
  assert.deepEqual(liveQuestions.map(q => q.key),
    ['live_orders', 'live_sessions', 'live_ads', 'live_pacing', 'live_pacing_orders', 'live_status']);
  // Each family card shows exactly the contract's metrics of that family, and a
  // comparison only where the contract offers one.
  for (const family of ['orders', 'sessions', 'ads']) {
    const metrics = liveReaders.metrics.filter(m => m.family === family);
    for (const metric of metrics) {
      assert.match(sql['live_' + family], new RegExp(`AS ${metric.name}\\b`));
      assert.equal(new RegExp(`AS ${metric.name}__comparison`).test(sql['live_' + family]), metric.comparisons.length > 0, metric.name);
    }
  }
  assert.match(sql.live_orders, /IF\(\{\{live_compare\}\} = 'yesterday', today\.prior_day_value, today\.prior_week_value\)/);
  assert.match(sql.live_ads, /marketing_efficiency_ratio_gross_after_discounts_summary/);
  assert.match(sql.live_pacing, /curve\.metric_name = 'order_gross_revenue_after_discounts_summary'/);
  assert.match(sql.live_pacing_orders, /curve\.metric_name = 'order_count_summary'/);
  assert.match(sql.live_pacing, /FORMAT_TIMESTAMP\('%H:%M %z'/);
  assert.match(sql.live_status, /'not_enabled'/);
  assert.match(sql.live_status, /'not_yet_captured'/);
  // The freshness rule is the readers' own.
  assert.match(sql.live_orders, new RegExp(`interval ${liveReaders.policy.stale_after_seconds} second`));
  assert.ok(!installedQuery(liveQuestions[0], sql.live_orders, {...options}).includes('DATASET.'));
});
test('absence, disable and unknown capability remove Live placements without removing Core definitions', () => {
  for (const live of [undefined, {ready: false, reason: 'Disabled'}]) {
    const built = definitions(catalog, tables, foundationSql(), {...options, live});
    assert.ok(!built.nodes.some(n => n.key.startsWith('question:live_')));
    assert.ok(!built.nodes.some(n => n.key === 'dashboard:live'));
    assert.ok(built.unavailable.some(n => n.name === 'Live sales'));
  }
});
const response = enabled => ({status: 'completed', data: {cols: [{name: 'enabled'}], rows: [[enabled]]}});
test('cache checks are read-only and reject adaptive, unknown and truncated policies', async () => {
  for (const policies of [{data: [{strategy: {type: 'ttl', multiplier: 1}}]}, {}, {data: [], total: 2}]) {
    const calls = [];
    const api = async (method, path) => {
      calls.push([method,path]);
      if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
      if (path === '/api/cache?model=root') return policies;
      throw Error('Unexpected call');
    };
    assert.equal((await readLiveCapability(api, tables, options)).ready, false);
    assert.ok(calls.every(([method]) => method === 'GET'));
  }
});
test('a current build turns Live on, and only a fresh empty write turns it off', async () => {
  for (const [enabled, disabled, expected] of [[true, false, {ready: true}], [false, true, {disabled: true}], [false, false, {}]]) {
    const api = async (method, path, body) => {
      if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
      if (path === '/api/cache?model=root') return {data: [{strategy: {type: 'nocache'}}]};
      assert.equal(method, 'POST'); assert.equal(path, '/api/dataset');
      assert.match(body.native.query, new RegExp(`table_built_at >= TIMESTAMP_SUB\\(CURRENT_TIMESTAMP\\(\\), INTERVAL ${liveReaders.policy.stale_after_seconds} SECOND\\)`));
      assert.match(body.native.query, /__TABLES__` WHERE table_id = "rpt_live_executive_summary_hourly"/);
      assert.match(body.native.query, /AND sm_store_id = "store-a"/);
      return {status: 'completed', data: {cols: [{name: 'enabled'}, {name: 'disabled'}], rows: [[enabled, disabled]]}};
    };
    const result = await readLiveCapability(api, tables, options);
    assert.equal(result.ready, expected.ready === true);
    assert.equal(result.disabled, expected.disabled);
  }
  // Without the delivered table Live is neither on nor off.
  const absent = await readLiveCapability(async () => assert.fail('no call'), tables.filter(t => t.name !== LIVE_TABLE), options);
  assert.deepEqual([absent.ready, absent.disabled], [false, undefined]);
});
test('enterprise caching checks all overriding levels and a permissions failure remains unknown', async () => {
  const seen = [];
  const api = async (_method, path) => {
    seen.push(path);
    if (path === '/api/session/properties') return {version: {tag: 'v1.65.3'}};
    if (path === '/api/cache?model=question') throw Error('403');
    return {data: []};
  };
  assert.equal((await readLiveCapability(api, tables, options)).ready, false);
  assert.equal(seen.at(-1), '/api/cache?model=question');
});

test('every Live measure takes its contract format and label, and keeps each row currency', () => {
  const built = definitions(catalog, tables, foundationSql(), {...options,
    money: reportingMoney('EUR'), live: {ready: true}});
  const card = key => built.nodes.find(node => node.key === 'question:' + key).body();
  const setting = (key, column) => card(key).visualization_settings.column_settings[JSON.stringify(['name', column])];
  for (const metric of liveReaders.metrics) {
    const display = setting('live_' + metric.family, metric.name);
    assert.equal(display.column_title, metric.label);
    if (metric.value_format === 'percent') assert.equal(display.number_style, 'percent', metric.name);
    if (['currency', 'ratio'].includes(metric.value_format)) assert.equal(display.decimals, 2, metric.name);
  }
  assert.equal(setting('live_pacing', 'cumulative_sales').decimals, 2);
  assert.equal(setting('live_pacing', 'comparison_cumulative_sales').decimals, 2);
  assert.equal(setting('live_pacing_orders', 'cumulative_order_count').column_title, 'Cumulative orders');
  for (const question of liveQuestions) {
    for (const settings of Object.values(card(question.key).visualization_settings.column_settings ?? {})) {
      assert.equal(settings.currency, undefined, question.key + ' must retain the row currency');
    }
  }
});

test('archive only on explicit disable and restore the same managed IDs', async () => {
  const {api, cards, dashboards, calls} = fakeMetabase();
  const sync = async live => {
    const opts = {...options, live};
    const definition = definitions(catalog, tables, foundationSql(), opts);
    const plan = makePlan(definition, await snapshot(api, opts, definition.nodes), opts);
    return applyPlan(api, definition, opts, plan);
  };
  const enabled = {ready: true}, off = {ready: false, disabled: true};
  const {ids} = await sync(enabled);
  const card = cards.get(ids['question:live_orders']);
  const dashboard = dashboards.get(ids['dashboard:live']);
  const initialDashcardCount = dashboard.dashcards.length;
  assert.ok(initialDashcardCount > 0);
  await sync({ready: false});
  assert.ok(!dashboards.get(dashboard.id).archived);
  assert.ok(!cards.get(card.id).archived);
  const beforeArchive = calls.length;
  await sync(off);
  const archiveWrites = calls.slice(beforeArchive).filter(c => c.method === 'PUT');
  // Every archived Live object writes description (carrying liveHome) in a separate PUT before {archived: true}.
  for (const [kind, id] of [['dashboard', dashboard.id], ['card', card.id]]) {
    const objectPuts = archiveWrites.filter(c => c.path === `/api/${kind}/${id}`);
    assert.equal(objectPuts.length, 2, `${kind} ${id} should write description before archiving`);
    assert.ok(objectPuts[0].body.description.includes('"liveHome":') && objectPuts[0].body.archived === undefined);
    assert.deepEqual(objectPuts[1].body, {archived: true});
  }
  // Real Metabase strips dashcards from archived dashboard:live when question:live_* are archived.
  assert.equal(dashboards.get(dashboard.id).dashcards.length, 0);
  await sync(off);
  assert.ok(dashboards.get(dashboard.id).archived);
  assert.ok(cards.get(card.id).archived);
  // Trash may present a different collection_id on archived objects.
  dashboards.get(dashboard.id).collection_id = null;
  const restored = await sync(enabled);
  assert.deepEqual(restored.ids, ids);
  assert.ok(!dashboards.get(dashboard.id).archived);
  assert.ok(!cards.get(card.id).archived);
  assert.equal(dashboards.get(dashboard.id).dashcards.length, initialDashcardCount);
  cards.get(card.id).name = 'My edits';
  await sync(off);
  assert.ok(!cards.get(card.id).archived);
  await sync(enabled);
  assert.equal(cards.get(card.id).name, 'My edits');
});

test('a stale build never archives Live, and global enable-query-caching without nocache withholds it', async () => {
  const staleApi = async (_method, path) => {
    if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
    if (path === '/api/cache?model=root') return {data: [{strategy: {type: 'nocache'}}]};
    // An old build: no current rows, and no fresh write.
    if (path === '/api/dataset') return {status: 'completed', data: {cols: [{name: 'enabled'}, {name: 'disabled'}], rows: [[false, false]]}};
    throw Error('Unexpected call: ' + path);
  };
  const staleResult = await readLiveCapability(staleApi, tables, options);
  assert.equal(staleResult.ready, false);
  assert.equal(staleResult.disabled, undefined);

  // Stale capability must not archive existing Live objects.
  const {api, cards, dashboards} = fakeMetabase();
  const sync = async live => {
    const opts = {...options, live};
    const definition = definitions(catalog, tables, foundationSql(), opts);
    const plan = makePlan(definition, await snapshot(api, opts, definition.nodes), opts);
    return applyPlan(api, definition, opts, plan);
  };
  const {ids} = await sync({ready: true});
  await sync(staleResult);
  assert.ok(!dashboards.get(ids['dashboard:live']).archived);
  assert.ok(!cards.get(ids['question:live_orders']).archived);

  // Global enable-query-caching=true with empty root cache policies fails closed; explicit nocache allows Live.
  for (const [rootPolicies, expectedReady] of [[{data: []}, false], [{data: [{strategy: {type: 'nocache'}}]}, true]]) {
    const cacheApi = async (_method, path) => {
      if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}, 'enable-query-caching': true};
      if (path === '/api/cache?model=root') return rootPolicies;
      if (path === '/api/dataset') return {status: 'completed', data: {cols: [{name: 'enabled'}, {name: 'disabled'}], rows: [[true, false]]}};
      throw Error('Unexpected call: ' + path);
    };
    assert.equal((await readLiveCapability(cacheApi, tables, options)).ready, expectedReady);
  }
});

test('silently rewritten dashboard:live still archives while user edits before or after archival are preserved', async () => {
  const m = fakeMetabase();
  const sync = async live => {
    const opts = {...options, live};
    const definition = definitions(catalog, tables, foundationSql(), opts);
    const plan = makePlan(definition, await snapshot(m.api, opts, definition.nodes), opts);
    return {plan, applied: await applyPlan(m.api, definition, opts, plan)};
  };
  const enabled = {ready: true}, off = {ready: false, disabled: true};
  const {applied: {ids}} = await sync(enabled);
  const liveDashId = ids['dashboard:live'];
  // Metabase Postgres silently rewrites dashboard JSON without recording a revision.
  m.rewriteSilently(liveDashId, d => ({...d, dashcards: d.dashcards.map((c, i) =>
    i === 0 ? {...c, visualization_settings: {...c.visualization_settings, 'card.title': null}} : c)}));
  await sync(off);
  assert.ok(m.dashboards.get(liveDashId).archived, 'silently rewritten dashboard:live must archive cleanly');
  assert.equal(m.dashboards.get(liveDashId).dashcards.length, 0);

  // Re-enable restores cleanly even after silent rewrite + card archival stripping dashcards.
  const {applied: restored} = await sync(enabled);
  assert.equal(restored.ids['dashboard:live'], liveDashId);
  assert.ok(!m.dashboards.get(liveDashId).archived);
  assert.ok(m.dashboards.get(liveDashId).dashcards.length > 0);

  // Archive again, then simulate a user editing the archived dashboard via API: restore must refuse.
  await sync(off);
  assert.ok(m.dashboards.get(liveDashId).archived);
  await m.api('PUT', `/api/dashboard/${liveDashId}`, {name: 'User edited while archived'});
  const afterArchivedEdit = await sync(enabled);
  assert.equal(afterArchivedEdit.plan.actions.find(a => a.key === 'dashboard:live').action, 'conflict');
  assert.ok(m.dashboards.get(liveDashId).archived, 'user-edited archived dashboard:live must not be overwritten');

  // Fresh instance: a real user edit before disable must prevent archiving dashboard:live.
  const m2 = fakeMetabase();
  const sync2 = async live => {
    const opts = {...options, live};
    const definition = definitions(catalog, tables, foundationSql(), opts);
    const plan = makePlan(definition, await snapshot(m2.api, opts, definition.nodes), opts);
    return applyPlan(m2.api, definition, opts, plan);
  };
  const {ids: ids2} = await sync2(enabled);
  const dashId2 = ids2['dashboard:live'];
  const current = structuredClone(m2.dashboards.get(dashId2));
  await m2.api('PUT', `/api/dashboard/${dashId2}`, {dashcards: current.dashcards.map((c, i) => i === 0 ? {...c, size_y: c.size_y + 1} : c)});
  const edited = structuredClone(m2.dashboards.get(dashId2).dashcards);
  await sync2(off);
  assert.ok(!m2.dashboards.get(dashId2).archived, 'user-edited dashboard:live must not be archived');
  assert.deepEqual(m2.dashboards.get(dashId2).dashcards, edited);
  await sync2(enabled);
  assert.deepEqual(m2.dashboards.get(dashId2).dashcards, edited);
});

test('unrelated cache overrides do not withhold Live and only positive evidence disables it', async () => {
  const api = async (_, path) => {
    if (path === '/api/session/properties') return {version: {tag: 'v1.65.3'}};
    if (path === '/api/cache?model=root') return {data: []};
    if (path.startsWith('/api/cache')) return {data: [{model_id: 999, strategy: {type: 'ttl'}}]};
    if (path === '/api/dataset') return {status: 'completed', data: {cols: [{name:'enabled'},{name:'disabled'}], rows: [[false,true]]}};
    return [];
  };
  assert.equal((await readLiveCapability(api, tables, options)).disabled, true);
  assert.equal((await readLiveCapability(api, tables, {...options, database: 999})).disabled, undefined);
  const ownership = {objects: {'question:live_orders': {id: 999}}};
  assert.equal((await readLiveCapability(api, tables, {...options, ownership})).disabled, undefined);
});

test('disabling Live preserves questions placed on customer dashboards and refuses an incomplete inventory', async () => {
  const m = fakeMetabase();
  const enabled = {...options, live: {ready: true}, ownership: null};
  const built = definitions(catalog, tables, foundationSql(), enabled);
  const initial = await snapshot(m.api, enabled, built.nodes);
  const {ids, ownership} = await applyPlan(m.api, built, enabled, makePlan(built, initial, enabled));
  const off = {...options, live: {disabled: true}, ownership, incremental: true};
  const definition = definitions(catalog, tables, foundationSql(), off);
  const plan = async api => makePlan(definition, await snapshot(api, off, definition.nodes), off);
  const reviewed = await plan(m.api);
  const dashboard = m.dashboards.get(ids['dashboard:live']);
  const originalIds = dashboard.dashcards.map(c => c.card_id);
  const [first, second, third] = dashboard.dashcards;
  const copy = await m.api('POST', '/api/dashboard', {...dashboard, name: 'My custom dashboard',
    dashcards: [{...first, series: [{id: second.card_id}]}]});
  await assert.rejects(applyPlan(m.api, definition, off, reviewed), /stale/);
  const unknown = await plan((method, path) => path === '/api/dashboard/' + copy.id
    ? Promise.reject(new Error('Unavailable')) : m.api(method, path));
  assert.ok(!unknown.actions.some(a => a.kind === 'card' && a.action === 'archive'));
  const incomplete = await plan((method, path) => path === '/api/dashboard/' + copy.id
    ? {dashcards: [{card_id: first.card_id, series: [{}]}]} : m.api(method, path));
  assert.ok(!incomplete.actions.some(a => a.kind === 'card' && a.action === 'archive'));
  await applyPlan(m.api, definition, off, await plan(m.api));
  assert.deepEqual(m.dashboards.get(copy.id).dashcards, copy.dashcards);
  assert.ok(!m.cards.get(first.card_id).archived);
  assert.ok(!m.cards.get(second.card_id).archived);
  assert.ok(m.cards.get(third.card_id).archived);

  // On a later pass the managed dashboard in Trash still has those two cards.
  // Only the customer's remaining placement should keep a question active.
  await m.api('PUT', '/api/dashboard/' + copy.id, {dashcards: [first]});
  await applyPlan(m.api, definition, off, await plan(m.api));
  assert.ok(!m.cards.get(first.card_id).archived);
  assert.ok(m.cards.get(second.card_id).archived);
  const again = {...enabled, ownership, incremental: true};
  await applyPlan(m.api, built, again, makePlan(built, await snapshot(m.api, again, built.nodes), again));
  assert.deepEqual(m.dashboards.get(copy.id).dashcards, [first]);
  assert.deepEqual(m.dashboards.get(dashboard.id).dashcards.map(c => c.card_id), originalIds);
});

test('disabling Live leaves a blocked foundation layout intact', async () => {
  const m = fakeMetabase();
  const sync = async live => {
    const opts = {...options, live};
    const withCore = [...tables, foundationTables.find(t => t.name === 'obt_orders')];
    const definition = definitions(catalog, withCore, foundationSql(), opts);
    return applyPlan(m.api, definition, opts, makePlan(definition, await snapshot(m.api, opts, definition.nodes), opts));
  };
  const {ids} = await sync({ready: true});
  const foundation = m.dashboards.get(ids['dashboard:foundation']);
  const before = structuredClone(foundation.dashcards);
  await m.api('PUT', '/api/card/' + ids['question:orders'], {name: 'Customer orders'});
  const disabled = await sync({disabled: true});
  assert.ok(disabled.conflicts.some(a => a.key === 'dashboard:foundation' && a.action === 'blocked'));
  assert.deepEqual(m.dashboards.get(foundation.id).dashcards, before);
  assert.ok(!m.cards.get(ids['question:live_orders']).archived);
});

test('a comparison series is a dashboard edit even when the layout is unchanged', async () => {
  const m = fakeMetabase();
  const sync = async live => {
    const opts = {...options, live};
    const definition = definitions(catalog, tables, foundationSql(), opts);
    return applyPlan(m.api, definition, opts, makePlan(definition, await snapshot(m.api, opts, definition.nodes), opts));
  };
  const {ids} = await sync({ready: true});
  const dashboard = m.dashboards.get(ids['dashboard:live']);
  const edited = structuredClone(dashboard.dashcards);
  edited[0].series = [{id: edited[1].card_id}];
  await m.api('PUT', '/api/dashboard/' + dashboard.id, {dashcards: edited});
  const other = await m.api('POST', '/api/dashboard', {name: 'Unrelated dashboard', dashcards: []});
  await sync({disabled: true});
  assert.ok(!m.dashboards.get(dashboard.id).archived);
  assert.ok(!m.calls.some(c => c.path === '/api/dashboard/' + other.id), 'all Live questions already have retained placements');
  await sync({ready: true});
  assert.deepEqual(m.dashboards.get(dashboard.id).dashcards, edited);
});
