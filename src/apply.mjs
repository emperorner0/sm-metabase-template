import {marker, digest, definitionSource, stamp, cardContent, dashboardMeta, recordedDashboardContents, recordIds} from './ownership.mjs';
import {snapshot, makePlan, contentOf, collectionDefinition, mappings, newestRevision, readObject, dashboardReferences, archivedDashboardIds} from './snapshot.mjs';

async function curate(api, id, names) {
  const path = `/api/metric/${id}/dimension`;
  let dimensions = await api('GET', path + '?with-addable=true');
  const missing = names.filter(name => !dimensions.added.some(d => d.name === name));
  if (missing.length) {
    const available = dimensions.addable.flatMap(g => g.dimensions);
    const additions = missing.map(name => available.find(d => d.name === name));
    if (additions.some(d => !d)) throw new Error('Metabase did not expose a required metric dimension. Re-plan after a schema sync.');
    await api('POST', path + '/add', {dimensions: additions.map(d => ({id: d.id, mapping_target: d.mapping_target}))});
    dimensions = await api('GET', path);
  }
  const remove = dimensions.added.filter(d => !names.includes(d.name)).map(d => d.id);
  if (remove.length) await api('POST', path + '/remove', {dimension_ids: remove});
  const time = dimensions.added.find(d => d.name === names[0]);
  await api('POST', path + '/set-default', {dimension_id: time.id});
}

async function layoutDashboard(api, existing, node, ids, cards, collectionId, description) {
  const {layout, cards: placements} = node.body(ids);
  const tabs = layout.tabs.map((name, i) => ({id: existing.tabs?.find(t => t.name === name)?.id || -(i + 1), name, position: i}));
  const dashcards = placements.map((c, i) => {
    const tabId = c.tab === null ? null : tabs[c.tab].id;
    // Text cards have no question ID. Reuse only the placement on this tab.
    const prior = existing.dashcards?.find(d => d.card_id === c.card_id && (c.card_id !== null || d.dashboard_tab_id === tabId));
    return {id: prior?.id || -(i + 1), card_id: c.card_id, row: c.row, col: c.col, size_x: c.size_x, size_y: c.size_y,
      dashboard_tab_id: tabId, visualization_settings: c.visualization_settings,
      inline_parameters: c.inline_parameters ?? [],
      parameter_mappings: mappings(cards.get(c.key), c.card_id, layout.parameters)};
  });
  return api('PUT', `/api/dashboard/${existing.id}`, {name: layout.name, description, collection_id: collectionId,
    parameters: layout.parameters, tabs, dashcards});
}

// Restoring a question can make its placement visible again on either managed dashboard.
// Require both the exact recorded layout and the reviewed view without those questions.
function matchesReview(live, decision, actions) {
  if (digest(contentOf(live)) === decision.before) return true;
  if (live._kind !== 'dashboard') return false;
  const saved = marker(live.description);
  if (!saved) return false;
  const effective = live.archived ? {...live, collection_id: saved.liveHome} : live;
  const readings = [contentOf(effective), ...recordedDashboardContents(effective)];
  if (!readings.some(c => digest(c) === saved.content)) return false;
  const restored = new Set(actions.filter(a => a.kind === 'card' && a.action === 'restore').map(a => a.id));
  const dashcards = live.dashcards.filter(c => !restored.has(c.card_id));
  return digest(contentOf({...live, dashcards})) === decision.before;
}

export async function applyPlan(api, definition, options, reviewed, {notify = () => {}} = {}) {
  const state = await snapshot(api, options, definition.nodes);
  const fresh = makePlan(definition, state, options);
  if (fresh.digest !== reviewed.digest || digest({...reviewed, digest: undefined}) !== reviewed.digest) {
    throw new Error('The reviewed plan is stale or modified. Generate and review a new plan. No content was changed.');
  }
  const ids = new Map([...state.owned].map(([key, value]) => [key, value.id]));
  const cards = new Map([...state.owned].filter(([, v]) => v._kind === 'card'));
  const nodes = [collectionDefinition(options), ...definition.nodes];
  for (const node of nodes) {
    const decision = fresh.actions.find(a => a.key === node.key);
    if (['conflict', 'blocked'].includes(decision.action)) { notify(`${decision.action}: ${node.key}`); continue; }
    if (decision.action === 'unchanged') continue;
    let existing = state.owned.get(node.key);
    if (existing) {
      const live = await readObject(api, node.kind, existing.id);
      if (Boolean(live.archived) !== (decision.action === 'restore') || live.description !== existing.description ||
          !matchesReview(live, decision, fresh.actions))
        throw new Error(`Content changed during apply: ${node.key}. Stopped before overwriting it.`);
      existing = live;
    }
    if (decision.action === 'restore') {
      await api('PUT', `/api/${node.kind}/${existing.id}`, {archived: false, collection_id: state.collectionId});
    }
    const body = node.body(ids);
    const source = definitionSource(node, body);
    const collectionId = ids.get('collection:foundation');
    const pending = {key: node.key, scope: state.scope, source, content: digest(body), pending: true};
    let object;
    if (node.kind === 'card') {
      const payload = {...body, collection_id: collectionId};
      pending.content = digest(cardContent(payload));
      payload.description = stamp(body.description, pending);
      object = await api(existing ? 'PUT' : 'POST', `/api/card${existing ? '/' + existing.id : ''}`, payload);
      if (node.dimensions) await curate(api, object.id, node.dimensions);
      object = await readObject(api, 'card', object.id);
      await api('PUT', `/api/card/${object.id}`, {description: stamp(body.description, {...pending, pending: false, content: digest(contentOf(object))})});
      object = await readObject(api, 'card', object.id);
      cards.set(node.key, object);
    } else if (node.kind === 'snippet') {
      object = await api(existing ? 'PUT' : 'POST', `/api/native-query-snippet${existing ? '/' + existing.id : ''}`,
        {...body, description: stamp(body.description, pending)});
      object = {...await api('GET', `/api/native-query-snippet/${object.id}`), _kind: 'snippet'};
      await api('PUT', `/api/native-query-snippet/${object.id}`, {description: stamp(body.description, {...pending, pending: false, content: digest(contentOf(object))})});
    } else if (node.kind === 'dashboard') {
      const initial = {name: node.layout.name, description: stamp(node.layout.description, pending),
        parameters: node.layout.parameters, collection_id: collectionId};
      object = existing || await api('POST', '/api/dashboard', initial);
      if (existing) await api('PUT', `/api/dashboard/${object.id}`, initial);
      await layoutDashboard(api, object, node, ids, cards, collectionId, initial.description);
      object = {...await api('GET', `/api/dashboard/${object.id}`), _kind: 'dashboard'};
      // The revision the writes above left. Metabase can rewrite a dashboard's stored content
      // on its own without one, so the next plan tells its rewrite from an edit by this
      // revision rather than by the content (snapshot.mjs). The stamp below leaves one more
      // revision, which it cannot name; the plan allows for that one write.
      const revision = await newestRevision(api, object.id);
      const record = {...pending, pending: false, content: digest(contentOf(object)), ...(revision === null ? {} : {revision})};
      await api('PUT', `/api/dashboard/${object.id}`, {description: stamp(node.layout.description, record)});
    } else {
      object = await api(existing ? 'PUT' : 'POST', `/api/collection${existing ? '/' + existing.id : ''}`,
        {...body, description: stamp(body.description, pending)});
      object = {...await api('GET', `/api/collection/${object.id}`), _kind: 'collection'};
      await api('PUT', `/api/collection/${object.id}`, {description: stamp(body.description, {...pending, pending: false, content: digest(contentOf(object))})});
    }
    ids.set(node.key, object.id);
    notify(`${decision.action}: ${node.key}`);
  }
  const archivedIds = archivedDashboardIds(state, fresh.actions);
  for (const decision of fresh.actions.filter(a => a.action === 'archive')) {
    const {key, kind, id} = decision;
    const object = await readObject(api, kind, id);
    if (object.archived || object.description !== state.owned.get(key).description || digest(contentOf(object)) !== decision.before)
      throw new Error(`Content changed during apply: ${key}. Stopped before archiving it.`);
    const saved = {...marker(object.description), liveHome: state.collectionId};
    if (kind === 'dashboard') {
      const revision = await newestRevision(api, id);
      if (revision !== null) saved.revision = revision;
      // Record the layout actually archived, including any verified Metabase rewrites.
      saved.content = decision.before;
      saved.liveMeta = digest(dashboardMeta(object));
    }
    // Placements can change after the snapshot without changing the card.
    // An updated foundation should already have dropped its Live tab by now.
    if (kind === 'card' && !(await dashboardReferences(api, id))?.every(ref => archivedIds.has(ref)))
      throw new Error(`Dashboard references changed for ${key}. Re-plan before archiving it.`);
    // Persist the archive marker before archiving so Metabase versions that ignore description alongside archived:true keep liveHome.
    await api('PUT', `/api/${kind}/${id}`, {description: stamp(object.description, saved)});
    await api('PUT', `/api/${kind}/${id}`, {archived: true});
    const archived = await readObject(api, kind, id);
    if (!archived.archived || marker(archived.description)?.liveHome !== state.collectionId)
      throw new Error(`Could not verify archive of ${key}. Re-plan before continuing.`);
    if (kind === 'dashboard') archivedIds.add(id);
    notify(`archive: ${key}`);
  }
  return {ids: Object.fromEntries(ids), conflicts: fresh.actions.filter(a => ['conflict', 'blocked'].includes(a.action)),
    retained: fresh.retained, omitted: definition.unavailable, unsupportedMetrics: definition.unsupported?.length || 0,
    ...(state.ownership ? {ownership: recordIds(state.ownership, Object.fromEntries(ids), nodes)} : {})};
}
