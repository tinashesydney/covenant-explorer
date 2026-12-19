import { expect, test } from "vitest";
import { passagePool, visibleBridges, visibleParallels, visibleVoices, type ExplorerState } from "../src/lib/explore";
import { buildStudyIndex, resetSearchCount, searchCount, selectStudy } from "../src/lib/study-index";
import type { Passage, Study } from "../src/types";
import { readBundledStudies } from "./bundled-studies";

function state(partial: Partial<ExplorerState> = {}): ExplorerState {
  return {
    topicId: "01-abraham",
    passageId: "genesis-12-1-3",
    query: "",
    book: null,
    locationId: null,
    layer: "scripture",
    ...partial,
  };
}

test("indexed selection matches the explorer for bundled studies", () => {
  const solomon = readBundledStudies().find((study) => study.id === "solomon-4-prosperity");
  expect(solomon).toBeTruthy();
  const cases = [
    state(),
    state({ query: "Chullin", passageId: null, topicId: null }),
    state({ query: "pleroo", passageId: null, topicId: null, layer: "words" }),
    state({ locationId: "gibeon", passageId: null, topicId: null, layer: "map" }),
    state({ book: "Deuteronomy", query: "", passageId: null }),
  ];
  for (const current of cases) {
    const passages = passagePool(solomon!, current).map((passage) => passage.id);
    const bridges = visibleBridges(solomon!, current).map((bridge) => bridge.id);
    const voices = visibleVoices(solomon!, current).map((voice) => voice.id);
    const parallels = visibleParallels(solomon!, current).map((parallel) => parallel.id);
    const index = buildStudyIndex(solomon!);
    const selected = selectStudy(index, current);
    expect(selected.passages.map((passage) => passage.id)).toEqual(passages);
    expect(selected.bridges.map((bridge) => bridge.id)).toEqual(bridges);
    expect(selected.voices.map((voice) => voice.id)).toEqual(voices);
    expect(selected.parallels.map((parallel) => parallel.id)).toEqual(parallels);
  }
});

test("one thousand passages select in under 16 ms and a repeated selection does not search", () => {
  const passages: Passage[] = Array.from({ length: 1000 }, (_, index) => ({
    id: `p-${index}`,
    topicId: "topic",
    reference: `Psalm ${index + 1}:1`,
    book: index % 2 === 0 ? "Psalms" : "Proverbs",
    translation: "ASV",
    title: `Passage ${index}`,
    lead: "",
    text: index === 42 ? "A searchable alpha line about covenant mercy." : `Ordinary line ${index}`,
    themes: [],
    locationIds: [],
    wordBridgeIds: [],
    rabbinicIds: [],
    parallelIds: [],
  }));
  const study = {
    id: "bulk",
    title: "Bulk",
    series: "Test",
    studyNumber: 1,
    edition: "OSF v1",
    subtitle: "",
    scriptureTranslation: "ASV",
    copyrightNotice: "",
    provenance: "",
    summary: "",
    language: "en",
    topics: [{ id: "topic", number: "01", title: "All", summary: "Every passage", themes: [], passages }],
    wordBridges: [],
    rabbinicVoices: [],
    ancientParallels: [],
    locations: [],
    bibliography: [],
  } satisfies Study;
  const index = buildStudyIndex(study);
  const current = state({ topicId: "topic", passageId: null, query: "alpha" });
  selectStudy(index, current);
  const started = performance.now();
  const selected = selectStudy(index, { ...current, query: "covenant mercy" });
  expect(performance.now() - started).toBeLessThan(16);
  expect(selected.passages.some((passage) => passage.id === "p-42")).toBe(true);

  resetSearchCount();
  selectStudy(index, { ...current, query: "ordinary" });
  expect(searchCount()).toBe(1);
  selectStudy(index, { ...current, query: "ordinary" });
  expect(searchCount()).toBe(1);
  selectStudy(index, { ...current, query: "ordinary", layer: "words" });
  expect(searchCount()).toBe(1);
});
