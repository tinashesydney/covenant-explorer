import type { AncientParallel, Location, Passage, RabbinicVoice, Study, WordBridge } from "../types";

export type LayerId = "scripture" | "words" | "rabbis" | "scrolls" | "map";

export interface ExplorerState {
  topicId: string | null;
  passageId: string | null;
  query: string;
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

export function normalise(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, "'");
}

function haystack(value: unknown): string {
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
  const ids = new Set<string>();
  const needle = query.trim();
  if (!needle) return ids;
  for (const passage of allPassages(study)) {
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
  return ids;
}

export function passagePool(study: Study, state: ExplorerState): Passage[] {
  let passages = allPassages(study);
  if (state.locationId) {
    const location = study.locations.find((item) => item.id === state.locationId);
    const ids = new Set(location?.passageIds ?? []);
    passages = passages.filter((passage) => ids.has(passage.id));
  } else if (state.query.trim()) {
    const ids = searchPassageIds(study, state.query);
    passages = passages.filter((passage) => ids.has(passage.id));
  } else if (state.topicId) {
    passages = passages.filter((passage) => passage.topicId === state.topicId);
  }
  if (state.locationId && state.query.trim()) {
    const ids = searchPassageIds(study, state.query);
    passages = passages.filter((passage) => ids.has(passage.id));
  }
  return passages;
}

export function ensurePassage(study: Study, state: ExplorerState): ExplorerState {
  const pool = passagePool(study, state);
  if (pool.some((passage) => passage.id === state.passageId)) return state;
  const fallback = pool[0];
  return {
    ...state,
    passageId: fallback?.id ?? null,
    topicId: fallback?.topicId ?? state.topicId,
  };
}

function topicPassageIds(study: Study, topicId: string | null): Set<string> {
  return new Set(
    allPassages(study)
      .filter((passage) => passage.topicId === topicId)
      .map((passage) => passage.id),
  );
}

function selectLinked<T extends { id: string; passageIds: string[] }>(
  study: Study,
  state: ExplorerState,
  items: T[],
  passage: Passage | undefined,
  listedOnPassage: (id: string) => boolean,
): T[] {
  const query = state.query.trim();
  const poolIds = new Set(passagePool(study, state).map((item) => item.id));
  const linkedToPassage = (item: T) => (passage ? listedOnPassage(item.id) || item.passageIds.includes(passage.id) : false);

  if (query) {
    const hits = items.filter((item) => matchesQuery(item, query));
    if (!passage) return hits;
    return merge(hits, items.filter(linkedToPassage));
  }

  if (state.locationId) {
    return items.filter((item) => item.passageIds.some((id) => poolIds.has(id)) || linkedToPassage(item));
  }

  if (!passage) return items;
  const direct = items.filter(linkedToPassage);
  if (direct.length) return direct;
  const topicIds = topicPassageIds(study, passage.topicId);
  return items.filter((item) => item.passageIds.some((id) => topicIds.has(id)));
}

function merge<T extends { id: string }>(first: T[], second: T[]): T[] {
  const seen = new Set(first.map((item) => item.id));
  return [...first, ...second.filter((item) => !seen.has(item.id))];
}

export function visibleBridges(study: Study, state: ExplorerState): WordBridge[] {
  const passage = passageById(study, state.passageId);
  return selectLinked(study, state, study.wordBridges, passage, (id) => passage?.wordBridgeIds.includes(id) ?? false);
}

export function visibleVoices(study: Study, state: ExplorerState): RabbinicVoice[] {
  const passage = passageById(study, state.passageId);
  return selectLinked(study, state, study.rabbinicVoices, passage, (id) => passage?.rabbinicIds.includes(id) ?? false);
}

export function visibleParallels(study: Study, state: ExplorerState): AncientParallel[] {
  const passage = passageById(study, state.passageId);
  return selectLinked(study, state, study.ancientParallels, passage, (id) => passage?.parallelIds.includes(id) ?? false);
}

export function emphasisedLocationIds(study: Study, state: ExplorerState): string[] {
  const passage = passageById(study, state.passageId);
  if (state.locationId) return [state.locationId];
  if (state.query.trim()) {
    const poolIds = new Set(passagePool(study, state).map((item) => item.id));
    return study.locations
      .filter((location) => matchesQuery(location, state.query) || location.passageIds.some((id) => poolIds.has(id)))
      .map((location) => location.id);
  }
  return passage?.locationIds ?? [];
}

export function visibleLocations(study: Study, state: ExplorerState): Location[] {
  const ids = new Set(emphasisedLocationIds(study, state));
  const emphasised = study.locations.filter((location) => ids.has(location.id));
  return emphasised.length ? emphasised : study.locations;
}

export function stateToHash(state: ExplorerState): string {
  const params = new URLSearchParams();
  if (state.topicId) params.set("topic", state.topicId);
  if (state.passageId) params.set("passage", state.passageId);
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.locationId) params.set("place", state.locationId);
  if (state.layer !== "scripture") params.set("layer", state.layer);
  const value = params.toString();
  return value ? `#${value}` : "#";
}

export function stateFromHash(study: Study, hash: string): ExplorerState {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const firstTopic = study.topics[0];
  const state: ExplorerState = {
    topicId: params.get("topic") || firstTopic?.id || null,
    passageId: params.get("passage") || firstTopic?.passages[0]?.id || null,
    query: params.get("q") ?? "",
    locationId: params.get("place"),
    layer: isLayer(params.get("layer")) ? (params.get("layer") as LayerId) : "scripture",
  };
  return ensurePassage(study, state);
}
