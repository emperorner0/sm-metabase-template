import {digest, definitionSource, marker, prose, cardContent, dashboardContent, dashboardMeta, recordedDashboardContents, placedContent, actionFor, scopeFor, withoutFieldTypes, ownershipMap} from './ownership.mjs';

const list = value => Array.isArray(value) ? value : value.data;
const dimensionSummary = dimensions => (dimensions ?? []).map(d => ({name: d.name, default: !!d.default}))
  .sort((a, b) => a.name.localeCompare(b.name));
const paths = {collection: 'collection', card: 'card', dashboard: 'dashboard', snippet: 'native-query-snippet'};

// A plan reads every managed object, a few hundred, and apply and the second plan read them
// again. One at a time, each read waits out its own round trip to Metabase, which on a remote
// instance costs more than Metabase's own work; a few at a time overlap the waits without
// crowding a small instance.
const READ_CONCURRENCY = 4;

// read(item) for every item, at most READ_CONCURRENCY at once, answered in the items' order
// so the plan never depends on which read finished first. The first failure starts no further
// read and is thrown once the reads already started have settled.
async function readEach(items, read) {
  const results = new Array(items.length);
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { results[i] = await read(items[i]); } catch (error) { failed ??= {error}; }
    }
  };
  await Promise.all(Array.from({length: Math.min(READ_CONCURRENCY, items.length)}, worker));
  if (failed) throw failed.error;
  return results;
}

// One object as the plan compares it: a card in legacy MBQL, with a metric's dimensions.
export async function readObject(api, kind, id) {
  if (kind !== 'card') return {...await api('GET', `/api/${paths[kind]}/${id}`), _kind: kind};
  const card = await api('GET', `/api/card/${id}?legacy-mbql=true`);
  if (card.type === 'metric') card._dimensions = (await api('GET', `/api/metric/${id}/dimension`)).added;
  return {...card, _kind: 'card'};
}

// A recorded object's full read, or null when it no longer exists.
const readRecorded = (api, {kind, id}) => readObject(api, kind, id).catch(error => {
  if (error.status !== 404) throw error;
  return null;
});
const missing = ({kind, id}) => `The recorded ${kind} ${id} no longer exists; restore it or record its replacement.`;

const isLive = key => key === 'dashboard:live' || key.startsWith('question:live_');

// A hosted refresh for a template release (options.incremental) reads in full only what the
// plan may write or must compare. A recorded question or snippet whose listed ownership line is
// this install's, settled and unarchived, and names the definition it would be given now, is
// planned unchanged from that line: the line records the content the last apply left. Every
// other object is read: dashboards (the plan compares their placements and revision history),
// Live content, anything archived, incomplete, missing or redefined, and the questions on each
// dashboard the plan may write, whose filters it maps to them. A customer's edit to a question
// the release leaves alone then holds no release back; the daily verification reads everything
// and still reports it.
function listedEntries(recorded, scope, all) {
  const lists = {card: new Map(all.cards.map(o => [o.id, o])), snippet: new Map(all.snippets.map(o => [o.id, o]))};
  const entries = new Map();
  for (const [key, {kind, id}] of recorded) {
    const entry = lists[kind]?.get(id);
    const line = marker(entry?.description);
    if (entry && !entry.archived && !isLive(key) && line?.key === key && line.scope === scope && !line.pending) {
      entries.set(key, {...entry, _kind: kind, _listed: true});
    }
  }
  return entries;
}

// Reads in full each listed object whose definition changed and the listed questions on each
// dashboard the plan does not leave unchanged. A read that finds an object gone changes the IDs
// other definitions are built from, so this repeats until every listed object left names the
// definition built from the final IDs, as the plan will build it.
async function readUnsettled(api, map, state, nodes) {
  for (;;) {
    const ids = new Map([...state.owned].map(([key, value]) => [key, value.id]));
    const unsettled = new Set();
    for (const node of nodes) {
      const existing = state.owned.get(node.key);
      const source = definitionSource(node, node.body(ids));
      if (existing?._listed && marker(existing.description).source !== source) unsettled.add(node.key);
      if (node.kind === 'dashboard' && (!existing || marker(existing.description)?.pending ||
          actionFor(existing, source, contentOf, recordedDashboardContents).action !== 'unchanged')) {
        for (const key of node.dependencies) if (state.owned.get(key)?._listed) unsettled.add(key);
      }
    }
    if (!unsettled.size) return;
    const keys = [...unsettled];
    const objects = await readEach(keys, key => readRecorded(api, map.objects[key]));
    for (const [i, key] of keys.entries()) {
      if (objects[i]) state.owned.set(key, objects[i]);
      else { state.owned.delete(key); state.unmarked.set(key, missing(map.objects[key])); }
    }
  }
}

// An unmarked object with a managed name in the managed collection has lost its ownership
// line: report it rather than create a second managed copy beside it.
function reportUnmarked(definitions, state, home, cards, dashboards) {
  const unowned = object => !object.archived && marker(object.description)?.scope !== state.scope;
  for (const node of definitions.filter(n => !state.owned.has(n.key) && !state.unmarked.has(n.key) && ['card', 'dashboard'].includes(n.kind))) {
    const name = node.kind === 'card' ? node.body(new Map()).name : node.layout.name;
    const candidates = node.kind === 'card' ? cards : dashboards;
    if (candidates.some(o => unowned(o) && o.collection_id === home.id && o.name === name)) {
      state.unmarked.set(node.key, 'An unmarked object with this managed name is in the managed collection; restore its ownership line or move it out.');
    }
  }
}

// Metabase's revision history, newest first, as Metabase itself orders it.
const newestFirst = revisions => [...(Array.isArray(revisions) ? revisions : [])]
  .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)) || (b.id ?? 0) - (a.id ?? 0));

// The revision a dashboard is on now, for apply to record. null when Metabase serves no
// usable history: the record then carries no revision and the next plan says so.
export async function newestRevision(api, id) {
  let revisions;
  try { revisions = await api('GET', `/api/revision?entity=dashboard&id=${id}`); } catch { return null; }
  const [newest] = newestFirst(revisions);
  return Number.isSafeInteger(newest?.id) ? newest.id : null;
}

// Metabase rewrites a dashboard's stored content without a revision after the installer
// records it (observed on the demo's Postgres application database), so the recorded content
// can stop matching an untouched dashboard. What the record can still name is where the
// dashboard sat in Metabase's revision history: every write that changes the stored dashboard
// leaves a revision, and one that changes nothing leaves none. Apply records the revision its
// content writes left, and its own ownership stamp leaves exactly one more, which it cannot
// name because the write creates it. So a dashboard still on the recorded revision, or one
// revision past it, has had no edit since that record and may be updated. That asks nothing
// about who wrote a revision (the account the API key acts as changes with a key rotation or
// a new operator, and the previous install's account is gone) or what its diff holds
// (Metabase's serialized dashboard names `cards`, not `dashcards`).
//
// Anything else is an edit, including a customer's own description change, which would
// otherwise mask the edits before it, and the plan keeps reporting a conflict. So does a
// record from a template that did not record revisions ('unrecorded') and a Metabase that
// will not serve the history ('unavailable'): neither rules an edit out, and each says so in
// its own reason. An 'unrecorded' dashboard is not stuck: every apply that writes a dashboard
// records its revision, so the first refresh after this template heals each one whose content
// still matches its record or its definition, which is every dashboard but the already
// ambiguous ones.
const INSTALLER_TRAILING_WRITES = 1;
const INSTALLER_ARCHIVE_TRAILING_WRITES = 2;
async function revisionVerdict(api, dashboard) {
  const saved = marker(dashboard.description);
  if (!saved || saved.pending) return null;
  const archivedLive = dashboard.archived && Number.isSafeInteger(saved.liveHome);
  if (dashboard.archived && !archivedLive) return null;
  const effective = archivedLive ? {...dashboard, collection_id: saved.liveHome} : dashboard;
  const readings = [dashboardContent(effective), ...recordedDashboardContents(effective)];
  if (readings.some(c => digest(c) === saved.content)) return null;
  if (!Number.isSafeInteger(saved.revision)) return 'unrecorded';
  let revisions;
  try { revisions = await api('GET', `/api/revision?entity=dashboard&id=${dashboard.id}`); } catch { return 'unavailable'; }
  // Metabase keeps each object's newest 15 revisions, so a record that has dropped out of
  // the history sits behind at least that many writes: an edit.
  const trailing = archivedLive ? INSTALLER_ARCHIVE_TRAILING_WRITES : INSTALLER_TRAILING_WRITES;
  const position = newestFirst(revisions).findIndex(r => r.id === saved.revision);
  return position >= 0 && position <= trailing ? 'unedited' : 'edited';
}

// Where every managed dashboard the plan compares sits in Metabase's revision history.
async function markRevisions(api, owned) {
  for (const dashboard of [...owned.values()].filter(object => object._kind === 'dashboard')) {
    dashboard._revision = await revisionVerdict(api, dashboard);
  }
}

// Versions verified end to end on the demo warehouse (install, upgrade, unchanged second
// plan, every question and dashboard card run): v0.64.1 and v0.65.3, on 2026-11-08.
export const SUPPORTED_ENGINES = /^v[01]\.6[45]\./;

// Metabase lists direct and series placements, including dashboards in Trash.
// A missing write permission on any of them protects the question too.
export async function dashboardReferences(api, id) {
  try {
    const dashboards = await api('GET', `/api/card/${id}/dashboards`);
    return dashboards.map(d => d.id);
  } catch (error) {
    if (error.status !== 403) throw error;
    return null;
  }
}

export async function snapshot(api, options, definitions = []) {
  const version = await api('GET', '/api/session/properties');
  if (!SUPPORTED_ENGINES.test(version.version?.tag || '')) throw new Error('This installer supports Metabase 0.64 and 0.65 (or 1.64 and 1.65). No content was changed.');
  // The zone Metabase computes relative dates in: its report time zone, or the server's when unset.
  // Public, so any administrator reads it. Read only: the installer never changes global settings.
  const settings = {reportTimeZone: typeof version['report-timezone-long'] === 'string' ? version['report-timezone-long'] : null};
  const state = await managedSnapshot(api, options, definitions);
  if (options.live?.disabled === true) state.unreferencedLiveCards = await unreferencedLiveCards(api, state);
  return {...state, settings};
}

async function managedSnapshot(api, options, definitions) {
  const target = await api('GET', `/api/collection/${options.collection}`);
  // The target is the parent of the managed subcollection. Passing the managed
  // collection itself would plan a second foundation nested inside the first.
  if (marker(target?.description)) {
    throw new Error('That collection is a managed SourceMedium foundation. Use its parent collection ID. No content was changed.');
  }
  const scope = scopeFor(options);
  const [collections, archivedCollections, cards, archivedCards, dashboards, archivedDashboards, snippets, archivedSnippets] = await Promise.all([
    api('GET', '/api/collection'), api('GET', '/api/collection?archived=true'),
    api('GET', '/api/card'), api('GET', '/api/card?f=archived'),
    api('GET', '/api/dashboard'), api('GET', '/api/dashboard?f=archived'),
    api('GET', '/api/native-query-snippet'), api('GET', '/api/native-query-snippet?archived=true'),
  ]);
  const allDashboards = [...list(dashboards), ...list(archivedDashboards)];
  const dashboardIds = [dashboards, archivedDashboards].some(page => page.total > list(page).length)
    ? null : new Set(allDashboards.map(d => d.id));
  // null: a hosted install before its first apply recorded a map.
  if (options.ownership !== undefined) {
    return {dashboardIds, ...await recordedSnapshot(api, options, definitions, scope, {collections: [...list(collections), ...list(archivedCollections)],
      cards: [...new Map([...list(cards), ...list(archivedCards)].map(c => [c.id, c])).values()],
      dashboards: allDashboards, snippets: [...list(snippets), ...list(archivedSnippets)]})};
  }
  const owned = new Map();
  const duplicate = new Set();
  const remember = (object, kind, key) => {
    const m = marker(object.description);
    if (m?.scope !== scope && !key) return;
    key ||= m.key;
    if (owned.has(key)) duplicate.add(key);
    owned.set(key, {...object, _kind: kind});
  };
  for (const c of [...list(collections), ...list(archivedCollections)].filter(c => marker(c.description)?.scope === scope)) remember(await api('GET', `/api/collection/${c.id}`), 'collection');
  const managedCollection = owned.get('collection:foundation');
  const allCards = [...new Map([...list(cards), ...list(archivedCards)].map(c => [c.id, c])).values()];
  const managedCards = await readEach(allCards.filter(c => marker(c.description)?.scope === scope), c => readObject(api, 'card', c.id));
  for (const card of managedCards) remember(card, 'card');
  const managedDashboards = await readEach(allDashboards.filter(d => marker(d.description)?.scope === scope), d => api('GET', `/api/dashboard/${d.id}`));
  for (const dashboard of managedDashboards) remember(dashboard, 'dashboard');
  const names = new Map(definitions.filter(n => n.kind === 'snippet').map(n => [n.body(new Map()).name, n.key]));
  for (const s of [...list(snippets), ...list(archivedSnippets)]) {
    if (marker(s.description)?.scope === scope || names.has(s.name)) remember(s, 'snippet', names.get(s.name));
  }
  // Metabase assigns its own entity IDs, so the ownership line is the only
  // identity. Report its loss rather than create a second managed copy: an
  // unmarked object with a managed name inside the managed collection, or
  // managed content whose collection in the target parent lost its line.
  const unmarked = new Map();
  const unowned = object => !object.archived && marker(object.description)?.scope !== scope;
  if (managedCollection) {
    reportUnmarked(definitions, {scope, owned, unmarked}, managedCollection, allCards, allDashboards);
  } else {
    const homes = new Set([...owned.values()].filter(o => o._kind !== 'snippet' && !o.archived).map(o => o.collection_id));
    for (const listed of list(collections).filter(c => homes.has(c.id) && unowned(c))) {
      const home = await api('GET', `/api/collection/${listed.id}`);
      if (home.parent_id === options.collection) {
        unmarked.set('collection:foundation', `Managed content is in collection ${home.id} (${JSON.stringify(home.name)}), which has no ownership line; restore the line before updating.`);
      }
    }
  }
  await markRevisions(api, owned);
  return {dashboardIds, scope, owned, duplicate, unmarked, collectionId: managedCollection?.id};
}

// Which unrecorded object an interrupted apply created, from the objects that claim a managed
// key: collections in the target parent, cards and dashboards in the managed collection, and
// snippets with the managed name or line. Returns the object to adopt, null when there is none
// (the plan creates it), or the reason it cannot be adopted (the plan reports a conflict).
// Several claims are never resolved by choosing one. Collections record no creator; only the
// installer can place one in the target parent before setup opens. An archived claim is
// adopted, so the plan reports it preserved rather than creating a second object.
function recoverable(candidates, {key, scope, creator}) {
  if (!candidates.length) return null;
  if (candidates.length > 1) return 'Several objects claim this managed identity; preserved for review.';
  const [object] = candidates;
  const line = marker(object.description);
  if (line?.key !== key || line.scope !== scope) return 'An unrecorded object has this managed name; preserved. Rename or remove it.';
  if (object._kind !== 'collection' && object.creator_id !== creator) return 'Another Metabase user created this managed object; preserved for review.';
  return object;
}

// A hosted install records the ID of every object it manages (the ownership map) and reads
// those IDs, wherever the objects have moved. Metabase copies a question's description with
// the question, so a customer's copy carries the same ownership line. Discovering lines, as a
// customer-hosted install does, would report the copy and its original as duplicates and
// block their dashboards. Objects an interrupted apply created before their IDs were recorded
// are recovered (recoverable above) and recorded in the returned map, which the caller saves
// before applying.
async function recordedSnapshot(api, options, definitions, scope, all) {
  const map = ownershipMap(options.ownership, scope);
  const owned = new Map();
  const unmarked = new Map();
  const recorded = Object.entries(map.objects);
  const listed = options.incremental ? listedEntries(recorded, scope, all) : new Map();
  const objects = await readEach(recorded, ([key, entry]) => listed.get(key) ?? readRecorded(api, entry));
  for (const [i, [key, entry]] of recorded.entries()) {
    const object = objects[i];
    if (!object) {
      unmarked.set(key, missing(entry));
      continue;
    }
    const {kind, id} = entry;
    const line = marker(object.description);
    if (line && (line.key !== key || line.scope !== scope)) unmarked.set(key, `The recorded ${kind} ${id} carries another ownership line; preserved.`);
    owned.set(key, object);
  }
  const unrecorded = [collectionDefinition(options), ...definitions].filter(n => !map.objects[n.key]);
  if (unrecorded[0]?.key === 'collection:foundation' && Object.keys(map.objects).length) {
    throw new Error('The ownership map records content but not its collection. No content was changed.');
  }
  const recovered = {};
  // The installer's own user: which unrecorded objects it created.
  const {id: creator} = await api('GET', '/api/user/current');
  if (unrecorded.length) {
    const claims = (objects, key) => objects.filter(o => marker(o.description)?.scope === scope && marker(o.description).key === key);
    for (const node of unrecorded) {
      const home = owned.get('collection:foundation');
      let candidates = [];
      if (node.kind === 'collection') {
        candidates = (await Promise.all(claims(all.collections, node.key).map(c => readObject(api, 'collection', c.id))))
          .filter(c => c.parent_id === options.collection);
      } else {
        const name = node.kind === 'snippet' && node.body(new Map()).name;
        const listed = node.kind === 'snippet' ? all.snippets.filter(s => s.name === name || claims([s], node.key).length) :
          home && !unmarked.has('collection:foundation') ? claims(node.kind === 'card' ? all.cards : all.dashboards, node.key).filter(o => o.collection_id === home.id) : [];
        candidates = await Promise.all(listed.map(o => readObject(api, node.kind, o.id)));
      }
      const result = recoverable(candidates, {key: node.key, scope, creator});
      if (typeof result === 'string') unmarked.set(node.key, result);
      else if (result) {
        owned.set(node.key, result);
        recovered[node.key] = {kind: node.kind, id: result.id};
      }
    }
    const home = owned.get('collection:foundation');
    if (home) reportUnmarked(definitions, {scope, owned, unmarked}, home, all.cards, all.dashboards);
  }
  if (listed.size) await readUnsettled(api, map, {owned, unmarked}, [collectionDefinition(options), ...definitions]);
  await markRevisions(api, owned);
  const ownership = Object.keys(recovered).length ? {...map, revision: map.revision + 1, objects: {...map.objects, ...recovered}} : map;
  return {scope, owned, duplicate: new Set(), unmarked, collectionId: owned.get('collection:foundation')?.id, ownership, recovered: Object.keys(recovered)};
}

export function metricContent(card) {
  return {...cardContent(card), dimensions: (card._dimensions || []).map(d => ({
    name: d.name, display_name: d.display_name, default: !!d.default}))};
}
export const contentOf = object => object._kind === 'dashboard' ? dashboardContent(object) :
  object._kind === 'snippet' ? {name: object.name, content: object.content, description: prose(object.description)} :
  object._kind === 'collection' ? {name: object.name, description: object.description?.split('\nSM_METABASE_V1 ')[0], parent_id: object.parent_id} :
  object.type === 'metric' ? metricContent(object) : cardContent(object);

// How a dashboard card maps the dashboard's filters: to each template tag the card's
// question consumes, as a field filter or a value.
export function mappings(card, id, parameters) {
  if (id === null) return []; // Native text cards have no query.
  return parameters.flatMap(p => {
    const questionParameter = card.parameters?.find(q => q.id === p.id);
    const tag = card.dataset_query.native?.['template-tags']?.[p.id];
    // A multi-tab dashboard can have filters this question does not consume.
    if (!questionParameter && !tag) return [];
    const target = questionParameter?.target || [tag?.type === 'dimension' ? 'dimension' : 'variable', ['template-tag', p.id]];
    return [{parameter_id: p.id, card_id: id, target}];
  });
}

// A dashboard whose content is exactly what its definition writes holds no customer edit,
// whatever its ownership record says (a record taken from a read Metabase later reordered,
// or an apply stopped part way). Every card must already be installed for that to hold.
function matchesDefinition(existing, target, state) {
  const cards = new Map([...state.owned].filter(([, v]) => v._kind === 'card'));
  const {layout, cards: placements} = target;
  if (placements.some(c => c.card_id !== null && cards.get(c.key)?.id !== c.card_id)) return false;
  const defined = {name: layout.name, collection_id: state.collectionId ?? null, description: layout.description,
    parameters: layout.parameters, tabs: layout.tabs.map((name, position) => ({name, position})),
    dashcards: placements.map(c => ({card_id: c.card_id, row: c.row, col: c.col, size_x: c.size_x, size_y: c.size_y,
      visualization_settings: c.visualization_settings ?? {}, tab: c.tab, inline_parameters: c.inline_parameters,
      parameter_mappings: mappings(cards.get(c.key), c.card_id, layout.parameters)}))};
  return digest(withoutFieldTypes(placedContent(existing))) === digest(withoutFieldTypes(placedContent({...defined,
    tabs: defined.tabs.map(t => ({...t, id: t.position})), dashcards: defined.dashcards.map(({tab, ...c}) => ({...c, dashboard_tab_id: tab}))})));
}

export const collectionDefinition = options => ({key: 'collection:foundation', kind: 'collection', dependencies: [], body: () => ({
  name: 'SourceMedium foundation', parent_id: options.collection,
  description: 'Customer-owned SourceMedium dashboards, models and catalog-derived metrics. Refresh definitions with the SourceMedium adapter; add custom content separately.'})});

// A dashboard whose stored content stopped matching its record, where no revision rules an
// edit out. Both stay conflicts, told apart from a real edit for whoever reviews the plan.
const REVISION_CONFLICTS = {
  unrecorded: 'Installed before the installer recorded dashboard revisions, so a Metabase rewrite cannot be told from an edit; preserved. The next apply that updates it records one.',
  unavailable: 'Metabase did not serve this dashboard\'s revision history, so no edit can be ruled out; preserved.',
};

// Two zones agree for relative dates when they show the same local time in winter and in summer.
function sameClock(a, b) {
  const year = new Date().getUTCFullYear();
  try {
    return [0, 6].every(month => {
      const instant = new Date(Date.UTC(year, month, 15, 12));
      const local = timeZone => new Intl.DateTimeFormat('en-US', {timeZone, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).format(instant);
      return local(a) === local(b);
    });
  } catch { return false; }
}

// Global Metabase settings the dashboards depend on but the installer leaves to the administrator.
// The SQL closes periods in the reporting store's time zone (UTC without one), while Metabase
// resolves relative Date filters (Today, Last 30 days, This month) in its report time zone. When
// the two differ, a relative filter can select a day the questions do not treat as the same day.
function settingAdvice(settings, options) {
  const recommended = options.timeZone ?? 'UTC';
  const current = settings?.reportTimeZone;
  if (!current || sameClock(current, recommended)) return [];
  return [{name: 'report-timezone', current, recommended,
    reason: 'Relative Date filters (Today, Last 30 days, This month) follow Metabase\'s report time zone, ' +
      'and the questions close periods in the reporting store\'s time zone. Set Admin settings > Localization > ' +
      'Report timezone to the recommended zone. The installer does not change global settings.'}];
}

// Only untouched objects in their original collection may lose Live placements.
// Trash presents a different collection_id, and archiving the questions hides
// their placements without a dashboard revision. Recognize our own archive the
// same way on a subsequent disable as when restoring it.
function managedLiveContent(state, key, object) {
  const saved = marker(object.description);
  if (!saved || saved.key !== key || saved.scope !== state.scope || saved.pending ||
      state.unmarked.has(key) || state.duplicate.has(key)) return false;
  if (object.archived && ((!isLive(key) && key !== 'dashboard:foundation') || !Number.isSafeInteger(saved.liveHome) || saved.liveHome !== state.collectionId)) return false;
  const effective = object.archived ? {...object, collection_id: saved.liveHome} : object;
  if (effective.collection_id !== state.collectionId) return false;
  if (digest(contentOf(effective)) === saved.content) return true;
  return object._kind === 'dashboard' && (recordedDashboardContents(effective).some(c => digest(c) === saved.content) ||
    (object._revision === 'unedited' && (!object.archived || !saved.liveMeta || digest(dashboardMeta(object)) === saved.liveMeta)));
}

// Archiving a question removes it from every dashboard, even a customer's copy.
// Check the layouts we already have first. Fetch other layouts only while a
// question could still be archived. Unknown coverage protects every question.
async function unreferencedLiveCards(api, state) {
  if (!state.dashboardIds) return null;
  const candidates = new Set();
  const known = new Set();
  const protect = id => {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Missing dashboard question id.');
    candidates.delete(id);
  };
  const inspect = dashboard => {
    for (const card of dashboard.dashcards) {
      // Text and other virtual cards have an explicit null card_id.
      if (card.card_id !== null || card.card?.id != null) protect(card.card_id ?? card.card?.id);
      for (const series of card.series ?? []) protect(series.id);
    }
  };
  for (const [key, object] of state.owned) {
    if (key.startsWith('question:live_') && !object.archived && managedLiveContent(state, key, object)) candidates.add(object.id);
  }
  if (!candidates.size) return candidates;
  try {
    for (const [key, object] of state.owned) {
      if (object._kind !== 'dashboard') continue;
      known.add(object.id);
      if ((key === 'dashboard:live' || key === 'dashboard:foundation') && managedLiveContent(state, key, object)) continue;
      inspect(object);
    }
    // Only read external dashboards which actually reference a candidate.
    // Keep the full layout check for incomplete IDs or malformed series.
    const referenced = new Set();
    await readEach([...candidates], async id => {
      const refs = await dashboardReferences(api, id);
      if (!refs) candidates.delete(id);
      for (const ref of refs ?? []) {
        if (known.has(ref)) continue;
        if (!state.dashboardIds.has(ref)) throw new Error('Dashboard inventory changed.');
        candidates.delete(id);
        referenced.add(ref);
      }
    });
    await readEach([...referenced], async id => inspect(await api('GET', '/api/dashboard/' + id)));
  } catch { return null; }
  return candidates;
}

// A previous attempt may have stopped after archiving a dashboard but before
// its questions. Its remaining placements can be hidden unless it is returning.
export function archivedDashboardIds(state, actions) {
  const ids = new Set();
  for (const key of ['dashboard:foundation', 'dashboard:live']) {
    const object = state.owned.get(key);
    if (object?.archived && !actions.some(a => a.key === key) && managedLiveContent(state, key, object)) ids.add(object.id);
  }
  return ids;
}

export function makePlan(definition, state, options) {
  const nodes = [collectionDefinition(options), ...definition.nodes];
  const ids = new Map([...state.owned].map(([key, value]) => [key, value.id]));
  const actions = [];
  const liveCards = new Set([...state.owned].filter(([key]) => key.startsWith('question:live_')).map(([, card]) => card.id));
  for (const node of nodes) {
    const target = node.body(ids);
    const source = definitionSource(node, target);
    const existing = state.owned.get(node.key);
    const saved = marker(existing?.description);
    // A listed object (readUnsettled) is settled on this definition: its line records its content,
    // which is what the definition writes, so it has no change to report even when blocked.
    const listed = existing?._listed && saved.source === source;
    let result = listed ? {action: 'unchanged'} : actionFor(existing, source, contentOf,
      object => object._kind === 'dashboard' ? recordedDashboardContents(object) : []);
    if (result.action === 'conflict' && node.kind === 'dashboard' && !existing.archived && marker(existing.description) &&
        !marker(existing.description).pending && matchesDefinition(existing, target, state)) {
      result = {action: 'update', reason: 'Content matches the definition; its ownership record is refreshed.'};
    } else if (result.action === 'conflict' && node.kind === 'dashboard' && !existing.archived && existing?._revision === 'unedited') {
      result = {action: 'update', reason: 'Not edited since its last install (it is still on the revision the installer recorded); Metabase rewrote its stored content.'};
    } else if (result.action === 'conflict' && node.kind === 'dashboard' && !existing.archived && REVISION_CONFLICTS[existing?._revision]) {
      result = {action: 'conflict', reason: REVISION_CONFLICTS[existing._revision]};
    }
    if (existing && !existing.archived && marker(existing.description)?.pending) {
      const current = existing._kind === 'card' ? cardContent(existing) : ['collection', 'snippet'].includes(existing._kind) ? contentOf(existing) :
        {name: existing.name, collection_id: existing.collection_id ?? null,
          description: contentOf(existing).description, parameters: existing.parameters};
      const desired = node.kind === 'card' ? cardContent({...target, collection_id: state.collectionId}) : ['collection', 'snippet'].includes(node.kind) ? target :
        {name: node.layout.name, collection_id: state.collectionId,
          description: node.layout.description, parameters: node.layout.parameters};
      result = digest(withoutFieldTypes(current)) === digest(withoutFieldTypes(desired)) ? {action: 'resume'} :
        {action: 'conflict', reason: 'Incomplete content has changed; preserved.'};
    }
    if ((isLive(node.key) || node.key === 'dashboard:foundation') && existing?.archived && managedLiveContent(state, node.key, existing)) {
      result = {action: 'restore'};
    }
    if (node.key === 'dashboard:foundation' && !options.live?.ready && !options.live?.disabled &&
        existing?.dashcards?.some(card => liveCards.has(card.card_id)))
      result = {action: 'blocked', reason: 'Existing Live tab preserved until availability is verified.'};
    if (state.unmarked.has(node.key)) result = {action: 'conflict', reason: state.unmarked.get(node.key)};
    if (state.duplicate.has(node.key)) result = {action: 'conflict', reason: 'Duplicate managed identities; preserved.'};
    const blocked = ['collection:foundation', ...node.dependencies].some(key => key !== node.key && actions.some(a => a.key === key && ['conflict', 'blocked'].includes(a.action)));
    if (blocked) result = {action: 'blocked', reason: 'A dependency has customer edits or is unavailable.'};
    // Compared with the built definition, so a review lists only real changes.
    const previous = existing && !listed ? withoutFieldTypes(contentOf(existing)) : null;
    const proposed = node.dimensions ? {...target, dimensions: dimensionSummary(node.dimensions.map((name, i) => ({name, default: i === 0})))} : target;
    const before = node.dimensions && previous ? {...previous, dimensions: dimensionSummary(previous.dimensions)} : previous;
    const changes = (result.action === 'unchanged' || listed ? [] : Object.keys(proposed)).filter(k => digest(proposed[k]) !== digest(before?.[k] ?? null))
      .map(field => ({field, before: before?.[field] ?? null, after: proposed[field]}));
    actions.push({key: node.key, kind: node.kind, source, id: existing?.id ?? null, changes,
      before: listed ? saved.content : existing ? digest(contentOf(existing)) : null, ...result});
  }
  // Archiving a question would silently edit a foundation dashboard the
  // plan promised to leave alone because one of its dependencies is blocked.
  const blockedFoundation = actions.some(a => (a.key === 'collection:foundation' && a.action === 'conflict') ||
    (a.key === 'dashboard:foundation' && a.action === 'blocked'));
  if (options.live?.disabled === true && !blockedFoundation) {
    // Archive the dashboard before its cards. Never adopt a manual archive or an edited object.
    for (const [key, object] of [...state.owned].sort((a, b) => a[0].localeCompare(b[0]))) {
      // With no Core tabs there is no replacement layout. Archive the
      // unedited Live-only foundation too, preserving its ID for restore.
      const liveOnly = key === 'dashboard:foundation' && !actions.some(a => a.key === key) &&
        object.dashcards?.some(c => liveCards.has(c.card_id)) &&
        object.dashcards.every(c => c.card_id === null || liveCards.has(c.card_id));
      if ((!isLive(key) && !liveOnly) || object.archived) continue;
      const removable = object._kind === 'card' ? state.unreferencedLiveCards?.has(object.id) : managedLiveContent(state, key, object);
      if (!removable) continue;
      const saved = marker(object.description);
      const before = digest(contentOf(object));
      actions.push({key, kind: object._kind, id: object.id, before, action: 'archive', source: saved.source,
        changes: [{field: 'archived', before: false, after: true}]});
    }
  }
  const retained = [...state.owned.keys()].filter(key => !actions.some(a => a.key === key));
  const settings = settingAdvice(state.settings, options);
  const review = {format: 1, target: {url: options.url, database: options.database, dataset: options.dataset,
    metadataDataset: options.metadataDataset, collection: options.collection, store: options.store || null, asOf: options.asOf},
    actions, unsupported: [...definition.unavailable.map(item => ({...item, kind: 'content'})),
      ...(definition.unsupported ?? []).map(item => ({...item, kind: 'metric'}))], retained,
    ...(definition.formatting ? {formatting: definition.formatting} : {}),
    ...(settings.length ? {settings} : {}),
    // A plan reviewed against one ownership map is stale once the map changes.
    ...(state.ownership ? {ownership: {revision: state.ownership.revision}} : {})};
  return {...review, digest: digest(review)};
}
