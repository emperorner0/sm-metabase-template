import test from 'node:test';
import assert from 'node:assert/strict';
import {compileCatalog} from '../src/catalog.mjs';
import {definitions, foundationSql} from '../src/foundation.mjs';
import {snapshot, makePlan} from '../src/snapshot.mjs';
import {applyPlan} from '../src/apply.mjs';
import {cardContent} from '../src/ownership.mjs';
import {nativeCard, outputAliases, outputFormat} from '../src/content.mjs';
import {questions as recipes, outputFormats, outputDimensions} from '../foundation/questions.mjs';
import {modelColumnFormat, columnSettings, formattingFor, reportingMoney, valueFormats} from '../src/formats.mjs';
import {rows as sampleRows, emptyTypes} from '../scripts/ui-capture/rows.mjs';
import {rows, paidRows, foundationTables, tables, options, documented, fakeMetabase, columnFormats, withFormats} from './fixtures.mjs';

const sql = foundationSql();
const all = foundationTables;
const compiled = (catalogRows = withFormats([...rows, ...paidRows]), formats = columnFormats) =>
  compileCatalog(catalogRows, all, options.dataset, documented(all, formats));
const define = (catalog, reportingCurrency) => ({...definitions(catalog, all, sql, {...options, reportingCurrency}), unsupported: [],
  formatting: formattingFor(catalog)});
const card = (definition, key) => definition.nodes.find(n => n.key === key).body(new Map());
const setting = (body, column) => body.visualization_settings.column_settings?.[JSON.stringify(['name', column])];
async function plan(api, definition) { return makePlan(definition, await snapshot(api, options, definition.nodes), options); }

test('every published format maps to Metabase formatting, and an unknown one formats nothing', () => {
  assert.deepEqual(modelColumnFormat('currency'), {settings: {decimals: 2}});
  assert.equal(modelColumnFormat('currency').semantic_type, undefined);
  assert.deepEqual(modelColumnFormat('percent'), {semantic_type: 'type/Percentage', settings: {number_style: 'percent'}});
  assert.deepEqual(modelColumnFormat('count'), {semantic_type: 'type/Quantity'});
  assert.deepEqual(columnSettings('currency'), {decimals: 2});
  assert.equal(columnSettings('currency').currency, undefined);
  assert.deepEqual(columnSettings('ratio'), {decimals: 2});
  assert.deepEqual(columnSettings('identifier'), {number_separators: '.'});
  for (const format of [...valueFormats, null, 'dollars']) assert.equal(typeof columnSettings(format), 'object');
  assert.deepEqual(columnSettings('count'), {}, 'counts keep fractional attributed conversions visible');
  assert.deepEqual(modelColumnFormat(null), {});
});

test('the overall assignment rate appears only on its headline card', () => {
  const questions = define(compiled());
  const table = card(questions, 'question:attribution').visualization_settings;
  const headline = card(questions, 'question:assigned_share').visualization_settings;
  assert.equal(table['table.columns'].find(c => c.name === 'assigned_share').enabled, false);
  assert.equal(headline['scalar.field'], 'assigned_share');
});

test('models carry each column\'s unit; store and channel stay categories', () => {
  const definition = define(compiled());
  const model = card(definition, 'model:rpt_executive_summary_daily');
  const column = name => model.result_metadata.find(c => c.name === name);
  assert.equal(column('order_net_revenue').semantic_type, null);
  assert.deepEqual(column('order_net_revenue').settings, {decimals: 2});
  assert.equal(column('order_count').semantic_type, 'type/Quantity');
  assert.equal(column('order_count').settings, undefined);
  assert.equal(column('sm_store_id').semantic_type, 'type/Category');
  assert.equal(column('date').settings, undefined);
});

test('metric cards carry the catalog\'s unit under the column Metabase names', () => {
  const definition = define(compiled());
  assert.deepEqual(setting(card(definition, 'metric:order_net_revenue_summary'), 'sum'), {decimals: 2});
  assert.deepEqual(setting(card(definition, 'metric:marketing_efficiency_ratio_summary'), 'expression'), {decimals: 2});
  assert.deepEqual(setting(card(definition, 'metric:click_through_rate'), 'expression'), {number_style: 'percent'});
  assert.deepEqual(card(definition, 'metric:order_count_summary').visualization_settings, {});
});

test('every Core native output is a catalog metric, a declared unit or a dimension, and formats from it', () => {
  const types = new Set(['STRING', 'BYTES', 'INT64', 'FLOAT64', 'NUMERIC', 'BIGNUMERIC', 'DATE', 'DATETIME', 'TIMESTAMP', 'BOOL', 'STRUCT']);
  // Live reader outputs and precision come from live-hourly-v1, checked in live.test.mjs.
  for (const recipe of recipes.filter(recipe => !recipe.live)) {
    const aliases = outputAliases(sql[recipe.key]).filter(a => !types.has(a));
    const classified = a => !!recipe.metrics?.[a] || a in outputFormats || outputDimensions.includes(a) ||
      (/^compare2?_/.test(a) && classified(a.replace(/^compare2?_/, '')));
    const unclassified = aliases.filter(a => !classified(a));
    assert.deepEqual(unclassified, [], `${recipe.key} outputs need a unit or dimension`);
    for (const a of Object.keys(recipe.metrics || {})) assert.ok(aliases.includes(a), `${recipe.key}.${a} is not an output`);
  }
  for (const [alias, format] of Object.entries(outputFormats)) {
    assert.ok(valueFormats.includes(format));
    assert.ok(recipes.some(r => outputAliases(sql[r.key]).includes(alias)), `${alias} is in no recipe`);
  }
  const definition = define(compiled());
  const kpis = card(definition, 'question:kpis');
  const trend = card(definition, 'question:trend');
  for (const field of ['sku', 'period_presence', 'campaign_count', 'last_elapsed_month'])
    assert.equal(setting(trend, field), undefined, field + ' should not rewrite unrelated cards');
  assert.equal(setting(card(definition, 'question:product'), 'period_presence').column_title, 'Observed in');
  assert.deepEqual(setting(kpis, 'net_revenue'), {column_title: 'Net revenue', decimals: 2});
  assert.deepEqual(setting(kpis, 'mer'), {column_title: 'MER', decimals: 2});
  assert.deepEqual(setting(kpis, 'summary_orders'), {column_title: 'Orders'});
  assert.deepEqual(setting(kpis, 'compare_net_revenue'), {column_title: 'Net revenue (comparison)', decimals: 2}, 'comparisons display like their base');
  assert.deepEqual(setting(kpis, 'compare2_mer'), {column_title: 'MER (second comparison)', decimals: 2});
  // Changes are colored only where higher is better: spend and mixed-measure columns stay plain.
  const colored = key => (card(definition, `question:${key}`).visualization_settings['table.column_formatting'] || [])
    .map(rule => [rule.operator, rule.columns.join(',')]);
  assert.deepEqual(colored('comparison'), [['>', 'net_revenue_change,net_revenue_difference'],
    ['<', 'net_revenue_change,net_revenue_difference']]);
  assert.deepEqual(colored('stores'), [['>', 'net_revenue_change'], ['<', 'net_revenue_change']]);
  for (const key of ['paid_breakdown', 'deductions', 'product']) assert.deepEqual(colored(key), [], `${key} stays uncolored`);
  assert.equal(card(definition, 'question:geography_map').visualization_settings['table.column_formatting'], undefined);
  assert.deepEqual(setting(card(definition, 'question:paid_channel'), 'click_through_rate'),
    {column_title: 'CTR', number_style: 'percent'});
  assert.deepEqual(setting(card(definition, 'question:creatives'), 'image_url'), {column_title: 'Image', view_as: 'image'});
  assert.deepEqual(setting(card(definition, 'question:paid_channel'), 'clicks'), {column_title: 'Clicks'}, 'no forced decimals on counts');
});

test('reporting currency reaches monetary measures, comparisons and variants at the currency precision', () => {
  for (const [code, decimals] of [['EUR', 2], ['JPY', 0], ['KWD', 3]]) {
    const definition = define(compiled(), code);
    const money = {number_style: 'currency', currency: code, currency_style: 'symbol', currency_in_header: false, decimals};
    assert.deepEqual(setting(card(definition, 'metric:order_net_revenue_summary'), 'sum'), money);
    for (const [key, column] of [['kpis', 'net_revenue'], ['trend', 'compare_net_revenue'], ['kpi_spend', 'ad_spend'],
      ['comparison', 'period_net_revenue'], ['deductions', 'amount'], ['stores', 'net_revenue']]) {
      const {column_title, ...settings} = setting(card(definition, 'question:' + key), column);
      assert.deepEqual(settings, money, key + '.' + column);
    }
    for (const [key, column] of [['kpis', 'mer'], ['kpi_orders', 'summary_orders'], ['paid_trend', 'value'],
      ['comparison', 'net_revenue_change']]) {
      assert.equal(setting(card(definition, 'question:' + key), column)?.currency, undefined, key + '.' + column);
    }
    const model = card(definition, 'model:rpt_executive_summary_daily');
    assert.deepEqual(model.result_metadata.find(c => c.name === 'ad_spend').settings, {decimals: 2});
  }
});

test('subscription amounts retain the row currency in a workspace reporting in another currency', () => {
  const definition = define(compiled(), 'JPY');
  for (const [key, columns] of Object.entries({mrr_exposure: ['monthly_run_rate', 'at_risk_mrr'],
    collections: ['collected'], billing_queue: ['amount_due'], cohort_value: ['value_per_person']})) {
    const body = card(definition, 'question:' + key);
    assert.equal(setting(body, 'currency').column_title, 'Currency');
    for (const column of columns) {
      assert.equal(setting(body, column)?.currency, undefined, key + '.' + column);
      assert.notEqual(setting(body, column)?.decimals, 0, 'the reporting currency must not round source amounts to yen');
    }
  }
});

test('every Core sample result column uses the reporting currency only for reporting-denominated money', () => {
  const catalog = compiled();
  const definition = define(catalog, 'EUR');
  // Live reader outputs and precision come from live-hourly-v1, checked in live.test.mjs.
  for (const recipe of recipes.filter(recipe => !recipe.live)) {
    const body = card(definition, 'question:' + recipe.key);
    for (const column of Object.keys(sampleRows[recipe.key][0] ?? emptyTypes[recipe.key])) {
      const unit = outputFormat(recipe, column, catalog.metrics);
      const carriesCurrency = Object.hasOwn(sampleRows[recipe.key][0] ?? emptyTypes[recipe.key], 'currency');
      assert.equal(setting(body, column)?.currency, unit === 'currency' && !carriesCurrency ? 'EUR' : undefined, recipe.key + '.' + column);
    }
  }
});

test('native questions format unaliased and wildcard money fields without rewriting ordinary SQL text', () => {
  const table = {fields: [{name: 'amount'}]};
  const recipe = {table: 'example', requires: {other: ['refunds']}};
  const render = sql => nativeCard(recipe, sql, {...options, money: reportingMoney('EUR')}, table);
  const query = "SELECT amount, 'FORMAT_MONEY(amount)' AS label FROM example";
  assert.equal(render(query).dataset_query.native.query, query);
  assert.equal(setting(render(query), 'amount').currency, 'EUR');
  const wildcard = render('SELECT example.*, other.* FROM example JOIN other USING (id)');
  assert.equal(setting(wildcard, 'amount').currency, 'EUR');
  assert.equal(setting(wildcard, 'refunds').currency, 'EUR');
});

test('a symbol-free install refreshes in place and removes symbols when the roster becomes mixed', async () => {
  const m = fakeMetabase();
  const catalog = compiled();
  const previous = define(catalog);
  await applyPlan(m.api, previous, options, await plan(m.api, previous));
  const installed = [...m.cards.values()].find(c => c.name === 'Net revenue' && c.type === 'question');
  for (const code of ['EUR', null]) {
    const next = define(catalog, code);
    const otherCurrency = define(catalog, 'CAD');
    const outdated = await plan(m.api, otherCurrency);
    await assert.rejects(applyPlan(m.api, next, options, outdated), /plan is stale/);
    const changes = await plan(m.api, next);
    for (const key of ['question:field_dictionary', 'question:creative_assets', 'question:start_product']) {
      assert.equal(changes.actions.find(a => a.key === key).action, 'unchanged', key);
    }
    const revenue = changes.actions.find(a => a.key === 'question:kpis');
    assert.equal(revenue.action, 'update');
    assert.equal(revenue.id, installed.id);
    await applyPlan(m.api, next, options, changes);
    assert.equal(setting(m.cards.get(installed.id), 'net_revenue').currency, code ?? undefined);
    assert.ok((await plan(m.api, next)).actions.every(a => a.action === 'unchanged'));
  }
});

test('an install made before formats were published upgrades in place, then plans unchanged', async () => {
  const m = fakeMetabase();
  const unformatted = define(compiled(rows.map(r => ({...r, value_format: null})), {}));
  assert.equal(unformatted.formatting.published, false);
  assert.match(unformatted.formatting.note, /catalog-mapped outputs are unformatted/);
  assert.deepEqual(setting(card(unformatted, 'question:kpis'), 'net_revenue'), {column_title: 'Net revenue'});
  assert.deepEqual(setting(card(unformatted, 'question:retention'), 'second_purchase_rate'), {column_title: 'Second-purchase rate', number_style: 'percent'});
  await applyPlan(m.api, unformatted, options, await plan(m.api, unformatted));
  // Installs made before this adapter formatted anything recorded content digests
  // without a settings key; an unformatted model must still project exactly that, or
  // every existing customer model would plan as a customer edit (a conflict).
  for (const model of [...m.cards.values()].filter(c => c.type === 'model')) {
    assert.ok(cardContent(model).result_metadata.every(c => !('settings' in c)));
  }
  const formatted = define(compiled(withFormats(rows)));
  const upgrade = await plan(m.api, formatted);
  assert.deepEqual(upgrade.actions.filter(a => ['conflict', 'blocked'].includes(a.action)), []);
  assert.equal(upgrade.actions.find(a => a.key === 'model:rpt_executive_summary_daily').action, 'update');
  assert.equal(upgrade.actions.find(a => a.key === 'question:kpis').action, 'update');
  await applyPlan(m.api, formatted, options, upgrade);
  const model = [...m.cards.values()].find(c => c.type === 'model' && c.name.includes('executive summary'));
  assert.deepEqual(model.result_metadata.find(c => c.name === 'ad_spend').settings, {decimals: 2});
  assert.ok((await plan(m.api, formatted)).actions.every(a => a.action === 'unchanged'));
});

test('the plan reports numeric model columns the warehouse publishes no unit for', () => {
  const catalog = compiled(withFormats(rows), {...columnFormats, ad_spend: null});
  const formatting = formattingFor(catalog);
  assert.equal('currency' in formatting, false);
  assert.deepEqual(formatting.unformatted.find(m => m.model.endsWith('rpt_executive_summary_daily')).columns, ['ad_spend']);
  assert.ok(!formatting.unformatted.some(m => m.columns.includes('sm_store_id')), 'only numeric columns');
  assert.equal(compiled(withFormats(rows), {}).metrics.find(m => m.name === 'order_net_revenue_summary').valueFormat, 'currency');
});

test('platform asset fields are labeled only on the current inventory question', () => {
  const definition = define(compiled());
  assert.equal(setting(card(definition, 'question:creative_assets'), 'asset_performance_label').column_title, 'Platform rating');
  assert.equal(setting(card(definition, 'question:creatives'), 'asset_performance_label'), undefined);
});
