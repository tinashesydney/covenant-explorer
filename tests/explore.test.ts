import { expect, test } from "vitest";
import studyJson from "../data/studies/solomon-4-prosperity.json";
import { parseStudyPayload } from "../src/lib/osf";
import { readBundledStudies } from "./bundled-studies";
import {
  contextualBridges,
  emphasisedLocationIds,
  ensurePassage,
  isExplorerHash,
  normalise,
  passageById,
  passagePool,
  stateFromHash,
  stateToHash,
  studyIdFromHash,
  visibleBridges,
  visibleParallels,
  visibleVoices,
  type ExplorerState,
} from "../src/lib/explore";
const study = parseStudyPayload(studyJson);
const notice =
  "Scripture quotations taken from the (NASB®) New American Standard Bible®, Copyright © 1960, 1971, 1977, 1995, 2020 by The Lockman Foundation. Used by permission. All rights reserved. www.Lockman.org";

function state(partial: Partial<ExplorerState> = {}): ExplorerState {
  return ensurePassage(study, {
    topicId: "01-abraham",
    passageId: "genesis-12-1-3",
    query: "",
    book: null,
    locationId: null,
    layer: "scripture",
    ...partial,
  });
}

test("keeps the Abraham blessing in the NASB wording", () => {
  const passage = passageById(study, "genesis-12-1-3");
  expect(passage?.text.startsWith("1 Now the Lord said to Abram")).toBe(true);
  expect(passage?.text).toContain("And I will bless you");
  expect(passage?.text).toContain("all the families of the earth will be blessed.");
});

test("keeps Genesis 33:11 as accept, with the berakah bridge", () => {
  const passage = passageById(study, "genesis-33-11");
  expect(passage?.text).toContain("Please accept my gift");
  expect(passage?.wordBridgeIds).toContain("bridge-berakah-eulogia");
});

test("links a passage and its place in both directions", () => {
  const passage = passageById(study, "genesis-12-1-3");
  const ur = study.locations.find((location) => location.id === "ur");
  expect(passage?.locationIds).toContain("ur");
  expect(ur?.passageIds).toContain("genesis-12-1-3");
  const bridge = study.wordBridges.find((item) => item.id === "bridge-berakah-eulogia");
  expect(bridge?.passageIds).toContain("genesis-33-11");
  expect(bridge?.steps.some((step) => step.strong === "G2127" && step.transliteration === "eulogeō")).toBe(true);
  expect(bridge?.steps.some((step) => step.strong === "G2129")).toBe(true);
});

test("shows chayil and dynamis beside Deuteronomy 8:18", () => {
  const current = state({ topicId: "04-power-to-make-wealth", passageId: "deuteronomy-8-11-18" });
  const bridges = visibleBridges(study, current);
  const chayil = bridges.find((bridge) => bridge.id === "bridge-chayil-dynamis");
  expect(chayil).toBeTruthy();
  expect(chayil?.steps.some((step) => step.strong === "H2428")).toBe(true);
  expect(chayil?.steps.some((step) => step.transliteration.includes("dynamis"))).toBe(true);
  expect(visibleVoices(study, current).some((voice) => voice.id === "voice-niddah-70b")).toBe(true);
});

test("finds plēroō with or without the macron", () => {
  for (const query of ["pleroo", "plēroō"]) {
    const current = state({ query, passageId: null, topicId: null, layer: "words" });
    expect(visibleBridges(study, current).some((bridge) => bridge.id === "bridge-pleroo")).toBe(true);
    expect(passagePool(study, current).some((passage) => passage.id === "philippians-4-14-19")).toBe(true);
  }
});

test("finds perisseuō and autarkeia in 2 Corinthians 9", () => {
  const current = state({ query: "autarkeia", passageId: null, topicId: null });
  expect(visibleBridges(study, current).some((bridge) => bridge.id === "bridge-perisseuo-autarkeia")).toBe(true);
  expect(passagePool(study, current).some((passage) => passage.id === "2-corinthians-9-6-11")).toBe(true);
});

test("searching Chullin opens Jacob’s small jars", () => {
  const current = state({ query: "Chullin", passageId: null, topicId: null });
  expect(passagePool(study, current).map((passage) => passage.id)).toContain("genesis-32-24-25");
  expect(visibleVoices(study, current).some((voice) => voice.id === "talmud-chullin-91a")).toBe(true);
  const jars = state({ query: "small jars", passageId: null, topicId: null });
  expect(visibleVoices(study, jars).some((voice) => voice.summary.includes("small jars"))).toBe(true);
});

test("searching the fiery half-shekel keeps the Sefaria card", () => {
  const current = state({ query: "fiery", passageId: null, topicId: null });
  const voice = visibleVoices(study, current).find((item) => item.id === "voice-shekalim-fiery-half-shekel");
  expect(voice?.sefariaUrl).toBe("https://www.sefaria.org/Jerusalem_Talmud_Shekalim.1.4");
  expect(voice?.summary).toContain("fiery coin");
});

test("Gibeon brings Solomon’s dream and Josephus together", () => {
  const current = state({ locationId: "gibeon", passageId: null, topicId: null, layer: "map" });
  const ids = passagePool(study, current).map((passage) => passage.id);
  expect(ids).toContain("1-kings-3-5-13");
  expect(ids).toContain("2-chronicles-1-7-12");
  expect(visibleParallels(study, current).some((item) => item.id === "josephus-antiquities-8-2")).toBe(true);
  expect(emphasisedLocationIds(study, current)).toEqual(["gibeon"]);
});

test("leaves Ophir unnamed on the map", () => {
  const ophir = study.locations.find((location) => location.id === "ophir");
  expect(ophir?.pinned).toBe(false);
  expect(ophir?.latitude).toBeNull();
  expect(ophir?.longitude).toBeNull();
});

test("prints the Lockman NASB 2020 notice exactly", () => {
  expect(study.copyrightNotice).toBe(notice);
});

test("book filter matches the book field and keeps Galatians out of Genesis", () => {
  const abrahamic = readBundledStudies().find((item) => item.id === "abrahamic-covenant");
  expect(abrahamic).toBeTruthy();
  const pool = passagePool(abrahamic!, {
    topicId: "call-and-blessing",
    passageId: "gen-12-1-3",
    query: "",
    book: "Galatians",
    locationId: null,
    layer: "scripture",
  });
  expect(pool.length).toBeGreaterThan(0);
  expect(pool.every((passage) => passage.book === "Galatians")).toBe(true);
  expect(pool.some((passage) => passage.book === "Genesis")).toBe(false);
});

test("keeps direct word studies apart from the rest of the chapter", () => {
  const davidic = readBundledStudies().find((item) => item.id === "davidic-covenant");
  expect(davidic).toBeTruthy();
  const current = ensurePassage(davidic!, {
    topicId: "messianic-echo",
    passageId: "luke-1-32-33",
    query: "",
    book: null,
    locationId: null,
    layer: "words",
  });
  expect(visibleBridges(davidic!, current).map((bridge) => bridge.id)).toEqual(["bayit-oikos"]);
  expect(contextualBridges(davidic!, current).map((bridge) => bridge.id)).toContain("chesed-eleos");
  expect(visibleBridges(davidic!, current).some((bridge) => bridge.id === "chesed-eleos")).toBe(false);
});

test("search ignores Hebrew points and Greek combining marks", () => {
  expect(normalise("בַּיִת")).toBe(normalise("בית"));
  expect(normalise("οἶκος")).toBe("οικος");
  const davidic = readBundledStudies().find((item) => item.id === "davidic-covenant")!;
  for (const query of ["בית", "οικος"]) {
    const current = ensurePassage(davidic, {
      topicId: null,
      passageId: null,
      query,
      book: null,
      locationId: null,
      layer: "words",
    });
    expect(visibleBridges(davidic, current).some((bridge) => bridge.id === "bayit-oikos")).toBe(true);
  }
});

test("reload hash keeps Davidic Covenant on Luke 1:32-33", () => {
  const davidic = readBundledStudies().find((item) => item.id === "davidic-covenant")!;
  const current = ensurePassage(davidic, {
    topicId: "messianic-echo",
    passageId: "luke-1-32-33",
    query: "",
    book: null,
    locationId: null,
    layer: "scripture",
  });
  const hash = stateToHash(current, davidic.id);
  expect(studyIdFromHash(hash)).toBe("davidic-covenant");
  expect(hash).toContain("passage=luke-1-32-33");
  expect(stateFromHash(davidic, hash).passageId).toBe("luke-1-32-33");
  expect(isExplorerHash("#reading")).toBe(false);
});
