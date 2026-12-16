// Emit the installer's questions and resolved metric snippets for the offline SQL checks.
import {questions, presetRows} from '../foundation/questions.mjs';
import {rows, emptyTypes} from '../scripts/ui-capture/rows.mjs';
import {fixtureFoundation} from './fixtures.mjs';

// An optional argument names the reporting store's time zone, as the installer reads it; UTC without one.
const [timeZone] = process.argv.slice(2);
const {nodes} = fixtureFoundation(timeZone ? {timeZone} : {});
const snippets = new Map(nodes.filter(node => node.kind === 'snippet').map(node => {
  const {name, content} = node.body();
  return [name, content];
}));
const result = {};
for (const recipe of questions) {
  for (const {key} of [recipe, ...(recipe.variants || [])]) {
    const card = nodes.find(node => node.key === 'question:' + key)?.body(new Map());
    // This fixture models a default install, which has no Live entitlement.
    // Enabled Live readers are exercised separately in live.test.mjs.
    if (recipe.live) {
      if (card) throw Error('Default fixture unexpectedly enabled ' + key);
      continue;
    }
    if (!card) throw Error('Fixture catalog omitted ' + key);
    const query = card.dataset_query.native.query.replace(/\{\{snippet: ([^}]+)\}\}/g, (_, name) => {
      if (!snippets.has(name)) throw Error('Missing metric snippet ' + name);
      return snippets.get(name);
    });
    result[key] = {query, configured: card.visualization_settings['table.columns']?.map(col => col.name) ?? [],
      // Metabase writes a field filter with an alias (Date, Today) on it in place of the column.
      aliases: Object.fromEntries(Object.values(card.dataset_query.native['template-tags'])
        .filter(tag => tag.alias).map(tag => [tag.name, tag.alias])),
      // Without an alias, the source column Metabase writes the Date filter on.
      dateColumn: recipe.date ?? null,
      fixture: Object.keys(rows[recipe.key][0] ?? emptyTypes[recipe.key]),
      // A literal question's rows are its definition, so the check compares them whole.
      ...(recipe.literal ? {presets: presetRows(recipe.key)} : {})};
  }
}
console.log(JSON.stringify(result));
