import type { AncientParallel, Location, Passage, RabbinicVoice, Study, WordBridge } from "../types";

export type LayerId = "scripture" | "words" | "rabbis" | "scrolls" | "map";

export interface ExplorerState {
  topicId: string | null;
  passageId: string | null;
  query: string;
  book: string | null;
  locationId: string | null;
  layer: LayerId;
}

const layers: LayerId[] = ["scripture", "words", "rabbis", "scrolls", "map"];

export function isLayer(value: string | null): value is LayerId {
  return layers.includes(value as LayerId);
}

export function allPassages(study: Study): Passage[] {
  return study.topics.flatMap((topic) => topic.passages);
}

const passagesByTopic = new WeakMap<Study, Map<string, Passage[]>>();

/** Group every passage by topic in one pass and reuse the groups. */
function groupedPassages(study: Study): Map<string, Passage[]> {
  const known = passagesByTopic.get(study);
  if (known) return known;
  const grouped = new Map<string, Passage[]>();
  for (const passage of allPassages(study)) {
    const list = grouped.get(passage.topicId);
    if (list) list.push(passage);
    else grouped.set(passage.topicId, [passage]);
  }
  passagesByTopic.set(study, grouped);
  return grouped;
}

let passageSearches = 0;

/** Counts passage-pool searches. A repeated query, including a layer change, does not count again. */
export function resetPassageSearches(): void {
  passageSearches = 0;
}

export function passageSearchCount(): number {
  return passageSearches;
}

const passageHits = new WeakMap<Study, Map<string, Set<string>>>();

const HEBREW_POINTS = /[\u0591-\u05C7\u05F3\u05F4]/g;

export function normalise(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(HEBREW_POINTS, "")
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, "'");
}

const preparedSearch = new WeakMap<object, string>();
const preparedPassageSearch = new WeakMap<Passage, string>();

/** Remember a normalised search blob so later queries do not walk the object again. */
export function rememberSearchText(value: object, text: string): void {
  preparedSearch.set(value, text);
}

/** Remember the passage blob that also includes its topic title and summary. */
export function rememberPassageSearch(passage: Passage, text: string): void {
  preparedPassageSearch.set(passage, text);
}

export function searchText(value: unknown): string {
  return haystack(value);
}

function haystack(value: unknown): string {
  if (value && typeof value === "object") {
    const known = preparedSearch.get(value);
    if (known !== undefined) return known;
  }
  const parts: string[] = [];
  const walk = (item: unknown, key = ""): void => {
    if (typeof item === "string") {
      if (
        key === "id" ||
        key.endsWith("Ids") ||
        key.endsWith("Url") ||
        key === "sefariaUrl" ||
        key === "sourceUrl" ||
        key === "latitude" ||
        key === "longitude"
      ) {
        return;
      }
      parts.push(item);
      return;
    }
    if (typeof item === "number" || typeof item === "boolean" || item == null) return;
    if (Array.isArray(item)) {
      item.forEach((entry) => walk(entry, key));
      return;
    }
    if (typeof item === "object") {
      Object.entries(item).forEach(([childKey, child]) => walk(child, childKey));
    }
  };
  walk(value);
  return normalise(parts.join("\n"));
}

export function matchesQuery(value: unknown, query: string): boolean {
  const needle = normalise(query).trim();
  if (!needle) return true;
  return haystack(value).includes(needle);
}

export function passageById(study: Study, id: string | null): Passage | undefined {
  if (!id) return undefined;
  return allPassages(study).find((passage) => passage.id === id);
}

export function searchPassageIds(study: Study, query: string): Set<string> {
  const needle = normalise(query).trim();
  if (!needle) return new Set();
  let cache = passageHits.get(study);
  if (!cache) {
    cache = new Map();
    passageHits.set(study, cache);
  }
  const known = cache.get(needle);
  if (known) return known;
  passageSearches += 1;
  const ids = new Set<string>();
  for (const passage of allPassages(study)) {
    const prepared = preparedPassageSearch.get(passage);
    if (prepared !== undefined) {
      if (prepared.includes(needle)) ids.add(passage.id);
      continue;
    }
    const topic = study.topics.find((item) => item.id === passage.topicId);
    if (matchesQuery({ ...passage, topicTitle: topic?.title ?? "", topicSummary: topic?.summary ?? "" }, needle)) {
      ids.add(passage.id);
    }
  }
  const addLinked = (matches: boolean, passageIds: string[]) => {
    if (matches) passageIds.forEach((id) => ids.add(id));
  };
  for (const bridge of study.wordBridges) addLinked(matchesQuery(bridge, needle), bridge.passageIds);
  for (const voice of study.rabbinicVoices) addLinked(matchesQuery(voice, needle), voice.passageIds);
  for (const parallel of study.ancientParallels) addLinked(matchesQuery(parallel, needle), parallel.passageIds);
  for (const location of study.locations) addLinked(matchesQuery(location, needle), location.passageIds);
  cache.set(needle, ids);
  return ids;
}

export function passagePool(study: Study, state: ExplorerState): Passage[] {
  let passages = allPassages(study);
  if (state.book) {
    passages = passages.filter((passage) => passage.book === state.book);
  }
  if (state.locationId) {
    const location = study.locations.find((item) => item.id === state.locationId);
    const ids = new Set(location?.passageIds ?? []);
    passages = passages.filter((passage) => ids.has(passage.id));
  } else if (!state.book && state.topicId && !state.query.trim()) {
    passages = [...(groupedPassages(study).get(state.topicId) ?? [])];
  }
  if (state.query.trim()) {
    const ids = searchPassageIds(study, state.query);
    passages = passages.filter((passage) => ids.has(passage.id));
  }
  return passages;
}

export function ensurePassage(study: Study, state: ExplorerState, passages = passagePool(study, state)): ExplorerState {
  const pool = passages;
  if (pool.some((passage) => passage.id === state.passageId)) return state;
  const fallback = pool[0];
  return {
    ...state,
    passageId: fallback?.id ?? null,
    topicId: fallback?.topicId ?? state.topicId,
  };
}

function topicPassageIds(study: Study, topicId: string | null): Set<string> {
  if (!topicId) return new Set();
  return new Set((groupedPassages(study).get(topicId) ?? []).map((passage) => passage.id));
}

export interface LinkedGroups<T> {
  direct: T[];
  contextual: T[];
}

function selectLinked<T extends { id: string; passageIds: string[] }>(
  study: Study,
  state: ExplorerState,
  items: T[],
  passage: Passage | undefined,
  listedOnPassage: (id: string) => boolean,
  poolIds = new Set(passagePool(study, state).map((item) => item.id)),
): LinkedGroups<T> {
  const query = state.query.trim();
  const linkedToPassage = (item: T) => (passage ? listedOnPassage(item.id) || item.passageIds.includes(passage.id) : false);

  if (query) {
    const hits = items.filter((item) => matchesQuery(item, query));
    if (!passage) return { direct: hits, contextual: [] };
    return { direct: merge(hits, items.filter(linkedToPassage)), contextual: [] };
  }

  if (state.locationId) {
    return {
      direct: items.filter((item) => item.passageIds.some((id) => poolIds.has(id)) || linkedToPassage(item)),
      contextual: [],
    };
  }

  if (!passage) return { direct: items, contextual: [] };
  const direct = items.filter(linkedToPassage);
  const directIds = new Set(direct.map((item) => item.id));
  const topicIds = topicPassageIds(study, passage.topicId);
  const contextual = items.filter(
    (item) => !directIds.has(item.id) && item.passageIds.some((id) => topicIds.has(id)),
  );
  return { direct, contextual };
}

function merge<T extends { id: string }>(first: T[], second: T[]): T[] {
  const seen = new Set(first.map((item) => item.id));
  return [...first, ...second.filter((item) => !seen.has(item.id))];
}

function primaryLinked<T extends { id: string }>(groups: LinkedGroups<T>, state: ExplorerState, hasPassage: boolean): T[] {
  if (!hasPassage || state.query.trim() || state.locationId) return groups.direct;
  return groups.direct.length ? groups.direct : groups.contextual;
}

export function linkedBridges(study: Study, state: ExplorerState, poolIds?: Set<string>): LinkedGroups<WordBridge> {
  const passage = passageById(study, state.passageId);
  return selectLinked(
    study,
    state,
    study.wordBridges,
    passage,
    (id) => passage?.wordBridgeIds.includes(id) ?? false,
    poolIds,
  );
}

export function visibleBridges(study: Study, state: ExplorerState): WordBridge[] {
  return linkedBridges(study, state).direct;
}

export function contextualBridges(study: Study, state: ExplorerState): WordBridge[] {
  return linkedBridges(study, state).contextual;
}

export function visibleVoices(study: Study, state: ExplorerState, poolIds?: Set<string>): RabbinicVoice[] {
  const passage = passageById(study, state.passageId);
  const groups = selectLinked(
    study,
    state,
    study.rabbinicVoices,
    passage,
    (id) => passage?.rabbinicIds.includes(id) ?? false,
    poolIds,
  );
  return primaryLinked(groups, state, Boolean(passage));
}

export function visibleParallels(study: Study, state: ExplorerState, poolIds?: Set<string>): AncientParallel[] {
  const passage = passageById(study, state.passageId);
  const groups = selectLinked(
    study,
    state,
    study.ancientParallels,
    passage,
    (id) => passage?.parallelIds.includes(id) ?? false,
    poolIds,
  );
  return primaryLinked(groups, state, Boolean(passage));
}

export function emphasisedLocationIds(study: Study, state: ExplorerState, poolIds?: Set<string>): string[] {
  const passage = passageById(study, state.passageId);
  if (state.locationId) return [state.locationId];
  if (state.query.trim()) {
    const ids = poolIds ?? new Set(passagePool(study, state).map((item) => item.id));
    return study.locations
      .filter((location) => matchesQuery(location, state.query) || location.passageIds.some((id) => ids.has(id)))
      .map((location) => location.id);
  }
  return passage?.locationIds ?? [];
}

export function visibleLocations(study: Study, state: ExplorerState): Location[] {
  const ids = new Set(emphasisedLocationIds(study, state));
  const emphasised = study.locations.filter((location) => ids.has(location.id));
  return emphasised.length ? emphasised : study.locations;
}

const HASH_KEYS = ["study", "topic", "passage", "q", "place", "layer", "book"] as const;

export function studyIdFromHash(hash: string): string | null {
  const id = new URLSearchParams(hash.replace(/^#/, "")).get("study");
  return id || null;
}

export function isExplorerHash(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return HASH_KEYS.some((key) => params.has(key));
}

/**
 * Deterministic fragment: study, passage, query, layer, then the filters.
 * `osfGz` is kept last so it never occupies a view-state key.
 */
export function stateToHash(state: ExplorerState, studyId?: string | null, osfGz?: string | null): string {
  const params = new URLSearchParams();
  if (studyId) params.set("study", studyId);
  if (state.passageId) params.set("passage", state.passageId);
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.layer !== "scripture") params.set("layer", state.layer);
  if (state.topicId) params.set("topic", state.topicId);
  if (state.book) params.set("book", state.book);
  if (state.locationId) params.set("place", state.locationId);
  if (osfGz) params.set("osf-gz", osfGz);
  const value = params.toString();
  return value ? `#${value}` : "#";
}

export function osfGzFromHash(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, "")).get("osf-gz");
  return value || null;
}

/** A link that names both a remote study and an embedded payload. */
export function conflictingStudySelectors(search: string, hash: string): boolean {
  const remote = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("study");
  return Boolean(remote && osfGzFromHash(hash));
}

/** Fragment for the open study. Embedded studies keep their gzip payload, not a catalogue id. */
export function studyViewHash(study: Study, state: ExplorerState): string {
  return stateToHash(state, study.embedded ? null : study.id, study.embedded ? (study.osfGz ?? null) : null);
}

/**
 * State to commit after a study has normalised.
 * Remote loads keep the requested fragment. A local file or a study switch starts clean.
 */
export function stateForIncomingStudy(study: Study, requestedHash: string, preserveHash: boolean): ExplorerState {
  return stateFromHash(study, preserveHash ? requestedHash : "");
}

export function stateFromHash(study: Study, hash: string): ExplorerState {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const firstTopic = study.topics[0];
  const requestedPassage = params.get("passage");
  const passage = requestedPassage ? allPassages(study).find((item) => item.id === requestedPassage) : undefined;
  const topicParam = params.get("topic");
  const topicHasPassage = Boolean(
    passage &&
      topicParam &&
      study.topics.some((topic) => topic.id === topicParam && topic.passages.some((item) => item.id === passage.id)),
  );
  const openingPassage = firstTopic?.passages[0] ?? allPassages(study)[0];
  const state: ExplorerState = {
    topicId: topicHasPassage ? topicParam : passage?.topicId || topicParam || openingPassage?.topicId || firstTopic?.id || null,
    passageId: requestedPassage || openingPassage?.id || null,
    query: params.get("q") ?? "",
    book: params.get("book"),
    locationId: params.get("place"),
    layer: isLayer(params.get("layer")) ? (params.get("layer") as LayerId) : "scripture",
  };
  return ensurePassage(study, state);
}
