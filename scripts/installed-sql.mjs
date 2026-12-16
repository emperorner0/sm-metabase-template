// The SQL Metabase sends for an installed foundation question, with its filters expanded the
// way Metabase expands them. verify-sql.mjs compiles or runs it; ui-capture's --bq mode runs it
// to fill a local preview. Both read BigQuery as your own `bq` login.
import {questions} from '../foundation/questions.mjs';
import {foundationSql} from '../src/foundation.mjs';
import {installedQuery} from '../src/content.mjs';
import {filtersIn} from '../src/filters.mjs';

const literal = value => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** `--set name=value` pairs as an object. */
export const settingsFrom = pairs => Object.fromEntries(pairs.map(pair => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));

/**
 * The SQL Metabase sends for one installed question: a field filter becomes a predicate on its
 * column (the Date filter on its `dateAlias` when it has one, Today on its alias), a value filter becomes a literal,
 * and an optional clause whose filters are not all set disappears, as Metabase drops it.
 * `install` is the installer's dataset settings; `asOf` the cohort month, or null to roll.
 */
export function expandQuestion(question, sql, {install, settings, asOf, store, channel, from, to}) {
  const home = question.metadata ? install.metadataDataset : question.experimental ? install.experimentalDataset : install.dataset;
  const column = name => `\`${home}.${question.table}\`.\`${name}\``;
  const tags = {};
  for (const filter of filtersIn(sql, {store, asOf})) {
    const value = settings[filter.id] ?? (Array.isArray(filter.default) ? filter.default[0] : filter.default);
    // DATE() rather than CAST, which BigQuery does not use to prune partitions, so the bytes
    // reported are what an installed question's range filter reads.
    if (filter.id === 'date') tags.date = question.dateAlias ? `${question.dateAlias} BETWEEN DATE ${literal(from)} AND DATE ${literal(to)}`
      : `DATE(${column(question.date)}) BETWEEN DATE ${literal(from)} AND DATE ${literal(to)}`;
    // Today is the day Metabase gives it in its report time zone, here the install's UTC.
    else if (filter.id === 'today') tags.today = `${filter.alias} = DATE ${literal(settings.today ?? new Date().toISOString().slice(0, 10))}`;
    else if (filter.id === 'as_of_month') { if (settings.as_of_month ?? asOf) tags.as_of_month = `DATE ${literal(settings.as_of_month ?? asOf)}`; }
    // Channel starts clear on the dashboards, so it is set only when asked for.
    else if (filter.id === 'channel') { if (settings.channel ?? channel) tags.channel = `${column('sm_channel')} = ${literal(settings.channel ?? channel)}`; }
    // --store makes the Store filter a value the installed SQL compares the store column with.
    else if (filter.id === 'store') tags.store = filter.variable ? literal(store) : `${column('sm_store_id')} = ${literal(store)}`;
    else if (value === undefined) continue;
    else if (filter.column) tags[filter.id] = filter.type === 'string/contains' ?
      `STRPOS(LOWER(${column(filter.column)}), LOWER(${literal(value)})) > 0` : `${column(filter.column)} = ${literal(value)}`;
    else tags[filter.id] = filter.variable === 'number' ? String(Number(value)) : literal(String(value));
  }
  const fill = text => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, tag) => {
    if (!tags[tag]) throw new Error(`${question.key}: required filter ${tag} has no test value.`);
    return tags[tag];
  });
  return fill(installedQuery(question, sql, install).replace(/\[\[([\s\S]*?)\]\]/g, (_m, clause) =>
      [...clause.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every(m => tags[m[1]]) ? clause : ''));
}

/** Every installed card: each question and each variant on its question's SQL, with that SQL. */
export function installedCards() {
  const sql = foundationSql();
  return questions.flatMap(question => [question, ...(question.variants || []).map(variant => ({...question, ...variant}))]
    .map(card => [card, sql[question.key]]));
}
