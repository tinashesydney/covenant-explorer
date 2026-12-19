import type { AncientParallel, Passage, RabbinicVoice, Study, WordBridge } from "../types";
import {
  emphasisedLocationIds,
  ensurePassage,
  linkedBridges,
  passagePool,
  passageSearchCount,
  rememberPassageSearch,
  rememberSearchText,
  resetPassageSearches,
  searchText,
  visibleParallels,
  visibleVoices,
  type ExplorerState,
} from "./explore";

export interface StudySelection {
  passages: Passage[];
  passageId: string | null;
  topicId: string | null;
  bridges: WordBridge[];
  contextualBridges: WordBridge[];
  voices: RabbinicVoice[];
  parallels: AncientParallel[];
  emphasis: string[];
}

export interface StudyIndex {
  study: Study;
  passages: Passage[];
  cacheKey: string;
  cache: StudySelection | null;
}

export function resetSearchCount(): void {
  resetPassageSearches();
}

export function searchCount(): number {
  return passageSearchCount();
}

function selectionKey(state: ExplorerState): string {
  return [state.topicId, state.passageId, state.query, state.book, state.locationId, state.layer].join("\u0000");
}

/** Build the normalised search blobs once per study object. */
export function buildStudyIndex(study: Study): StudyIndex {
  const topicById = new Map(study.topics.map((topic) => [topic.id, topic]));
  const passages = study.topics.flatMap((topic) => topic.passages);
  for (const passage of passages) {
    const topic = topicById.get(passage.topicId);
    rememberPassageSearch(
      passage,
      searchText({
        ...passage,
        topicTitle: topic?.title ?? "",
        topicSummary: topic?.summary ?? "",
      }),
    );
  }
  for (const bridge of study.wordBridges) rememberSearchText(bridge, searchText(bridge));
  for (const voice of study.rabbinicVoices) rememberSearchText(voice, searchText(voice));
  for (const parallel of study.ancientParallels) rememberSearchText(parallel, searchText(parallel));
  for (const location of study.locations) rememberSearchText(location, searchText(location));
  return { study, passages, cacheKey: "", cache: null };
}

/**
 * One selection for the current explorer state.
 * Repeating the same state, including a palette switch that does not change it, does not search again.
 */
export function selectStudy(index: StudyIndex, state: ExplorerState): StudySelection {
  const key = selectionKey(state);
  if (index.cache && index.cacheKey === key) return index.cache;
  const study = index.study;
  const passages = passagePool(study, state);
  const poolIds = new Set(passages.map((passage) => passage.id));
  const bridges = linkedBridges(study, state, poolIds);
  const ensured = ensurePassage(study, state, passages);
  const selection: StudySelection = {
    passages,
    passageId: ensured.passageId,
    topicId: ensured.topicId,
    bridges: bridges.direct,
    contextualBridges: bridges.contextual,
    voices: visibleVoices(study, state, poolIds),
    parallels: visibleParallels(study, state, poolIds),
    emphasis: emphasisedLocationIds(study, state, poolIds),
  };
  index.cacheKey = key;
  index.cache = selection;
  return selection;
}
