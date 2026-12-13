import assert from 'node:assert/strict';
import {test} from 'node:test';
import {liveContract, liveQuestions} from '../foundation/live.mjs';
import {definitions, foundationSql} from '../src/foundation.mjs';
import {installedQuery} from '../src/content.mjs';
import {readLiveCapability} from '../src/http.mjs';
import {reportingMoney} from '../src/formats.mjs';
import {options, fakeMetabase} from './fixtures.mjs';
import {snapshot, makePlan} from '../src/snapshot.mjs';
import {applyPlan} from '../src/apply.mjs';
const tables = [{name: 'dim_stores', schema: options.dataset, fields: ['sm_store_id', 'store_name'].map((name, id) => ({name, id}))},
  ...Object.entries(liveContract.schemas).map(([name, fields]) => ({name, schema: options.dataset, fields: fields.map((field, id) => ({...field, id}))})),
  {name: 'obt_orders', schema: options.dataset, fields: liveQuestions.find(q => q.key === 'live_pacing_history').requires.obt_orders.map((name,id) => ({name,id}))}];
const catalog = {models: [], metrics: [], unavailable: []};
test('Live cards bind canonical readers independently, retain per-store context and standalone scope', () => {
  const sql = foundationSql();
  const built = definitions(catalog, tables, sql, {...options, live: {ready: true}});
  for (const question of liveQuestions) {
    const node = built.nodes.find(n => n.key === 'question:' + question.key);
    assert.ok(node, question.key);
    const card = node.body();
    assert.ok(!card.dataset_query.native.query.includes('${'), question.key);
    assert.match(card.dataset_query.native.query, /dim_stores`\.sm_store_id = \{\{store\}\}/);
    assert.equal(card.dataset_query.native['template-tags'].store.required, true);
  }
  assert.ok(!sql.live_orders.includes('rpt_live_sessions_hourly'));
  assert.ok(!sql.live_sessions.includes('rpt_live_orders_hourly'));
  assert.ok(!sql.live_ads.includes('rpt_live_orders_hourly'));
  assert.match(sql.live_orders, /from daily group by 1, 2, 3/i);
  for (const key of ['live_ads', 'live_mer']) assert.match(sql[key], /current_report/);
  assert.match(sql.live_status, /COALESCE\(status.source_timezone, status.reporting_timezone\)/);
  assert.match(sql.live_status, /not_enabled/);
  assert.match(sql.live_status, /status\.checked_at IS NULL OR status\.checked_at NOT BETWEEN TIMESTAMP_SUB\(CURRENT_TIMESTAMP\(\), INTERVAL 600 SECOND\) AND TIMESTAMP_ADD\(CURRENT_TIMESTAMP\(\), INTERVAL 60 SECOND\) THEN 'unknown'/);
  assert.match(sql.live_status, /DATE_SUB\(CURRENT_DATE\(IF\(status\.metric_family = 'ads', COALESCE\(status\.source_timezone, status\.reporting_timezone\), status\.reporting_timezone\)\), INTERVAL 1 DAY\)/);
  assert.match(sql.live_status, /QUALIFY ROW_NUMBER\(\) OVER \(PARTITION BY status\.smcid, status\.metric_family, status\.source_system, status\.source_account_id ORDER BY status\.date DESC/);
  assert.match(sql.live_pacing_history, /core_confirmed_through/);
  assert.match(sql.live_pacing_history, /FORMAT_TIMESTAMP\('%H:%M %z'/);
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
test('current status is re-read and a disabled store is never inferred from relation existence', async () => {
  for (const enabled of [true, false]) {
    const api = async (method, path, body) => {
      if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
      if (path === '/api/cache?model=root') return {data: [{strategy: {type: 'nocache'}}]};
      assert.equal(method, 'POST'); assert.equal(path, '/api/dataset');
      assert.match(body.native.query, /checked_at BETWEEN/);
      assert.match(body.native.query, /AND smcid = "store-a"/);
      return response(enabled);
    };
    assert.equal((await readLiveCapability(api, tables, options)).ready, enabled);
  }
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

test('every Live measure uses producer precision and retains per-row currency despite install currency', () => {
  const built = definitions(catalog, tables, foundationSql(), {...options,
    money: reportingMoney('EUR'), live: {ready: true}});
  const card = key => built.nodes.find(node => node.key === 'question:' + key).body();
  const setting = (key, column) => card(key).visualization_settings.column_settings[JSON.stringify(['name', column])];
  for (const metric of liveContract.metrics) {
    const display = setting('live_' + metric.family, metric.column);
    assert.equal(display.decimals, metric.money ? 2 : 0, metric.column);
    assert.equal(display.column_title, metric.label);
  }
  for (const key of ['live_pacing', 'live_pacing_orders', 'live_pacing_history', 'live_pacing_history_orders']) {
    assert.equal(setting(key, 'cumulative_sales').decimals, 2);
    assert.equal(setting(key, 'cumulative_order_count').decimals, 0);
  }
  assert.equal(setting('live_mer', 'provisional_mer').decimals, 2);
  for (const question of liveQuestions) {
    for (const settings of Object.values(card(question.key).visualization_settings.column_settings)) {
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

test('stale disabled rows do not return disabled and global enable-query-caching without nocache withholds Live', async () => {
  let query = '';
  const staleApi = async (_method, path, body) => {
    if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
    if (path === '/api/cache?model=root') return {data: [{strategy: {type: 'nocache'}}]};
    if (path === '/api/dataset') {
      query = body.native.query;
      // Stale disabled rows (checked_at older than 600s) evaluate disabled=false in BigQuery.
      return {status: 'completed', data: {cols: [{name: 'enabled'}, {name: 'disabled'}], rows: [[false, false]]}};
    }
    throw Error('Unexpected call: ' + path);
  };
  const staleResult = await readLiveCapability(staleApi, tables, options);
  assert.equal(staleResult.ready, false);
  assert.equal(staleResult.disabled, undefined);
  assert.match(query, /state = 'disabled'\s+AND checked_at BETWEEN TIMESTAMP_SUB\(CURRENT_TIMESTAMP\(\), INTERVAL 600 SECOND\) AND TIMESTAMP_ADD\(CURRENT_TIMESTAMP\(\), INTERVAL 60 SECOND\)/);
  assert.match(query, /date >= DATE_SUB\(CURRENT_DATE\(IF\(metric_family = 'ads', COALESCE\(source_timezone, reporting_timezone\), reporting_timezone\)\), INTERVAL 1 DAY\)/);
  assert.match(query, /checked_at BETWEEN TIMESTAMP_SUB\(CURRENT_TIMESTAMP\(\), INTERVAL 600 SECOND\) AND TIMESTAMP_ADD\(CURRENT_TIMESTAMP\(\), INTERVAL 60 SECOND\)\) > 0 AS enabled/);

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
  await sync2(off);
  assert.ok(!m2.dashboards.get(dashId2).archived, 'user-edited dashboard:live must not be archived');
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

test('late sync verifies all parked definitions before archive', async () => {
  const expected = Object.entries(liveContract.empty_view_sha256);
  assert.equal(expected.length, 3);
  let views = expected;
  const api = async (_method, path, body) => {
    if (path === '/api/session/properties') return {version: {tag: 'v0.65.3'}};
    if (path === '/api/cache?model=root') return {data: [{strategy: {type: 'nocache'}}]};
    const query = body.native.query;
    const [names, rows] = query.includes('INFORMATION_SCHEMA.VIEWS')
      ? [['table_name','digest'], views]
      : [['enabled','disabled','parked'], [[false,false,true]]];
    return {status: 'completed', data: {cols: names.map(name => ({name})), rows}};
  };
  assert.equal((await readLiveCapability(api, tables, options)).disabled, true);
  views = expected.slice(1);
  assert.equal((await readLiveCapability(api, tables, options)).disabled, undefined);
  views = [...views, [expected[0][0], 'active']];
  assert.equal((await readLiveCapability(api, tables, options)).disabled, undefined);
});
