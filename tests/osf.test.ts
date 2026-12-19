import { expect, test } from "vitest";
import { parseStudyPayload, RELATIONSHIP_LABELS, validateStudyUrl } from "../src/lib/osf";
import { readBundledStudies } from "./bundled-studies";

test("loads all 4 built-in OSF v1 studies with relationship labels", () => {
  const studies = readBundledStudies();
  expect(studies.length).toBe(4);
  for (const study of studies) {
    expect(study.osfVersion).toBe("1.0");
    expect(study.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(study.integrity).toBe("self-consistent");
    expect(study.topics.length).toBeGreaterThan(0);
    for (const wb of study.wordBridges) {
      expect(RELATIONSHIP_LABELS[wb.relationshipType]).toBeTruthy();
    }
  }
});

test("parseStudyPayload normalizes minimal external OSF v1 JSON", () => {
  const external = {
    osf_version: "1.0",
    id: "external-test",
    title: "External OSF Study",
    sources: [],
    evidence: {
      verifier: "scripture-verify",
      verifier_version: "2.0.0",
      dimensions: {
        reference_exists: "pass",
        quotation_match: "not_checked",
        lexical_occurrence: "pass",
        permissions_status: "pass",
        source_availability: "offline_snapshot",
      },
    },
    rights: {
      scripture_translation: "ASV",
      copyright_notice: "Public domain.",
    },
    passages: [
      { id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." },
    ],
    word_studies: [
      {
        id: "w1",
        title: "Word (logos)",
        relationship_type: "canonical_allusion",
        passage_ids: ["p1"],
        steps: [{ role: "new-testament", term: "logos", strong: "G3056", gloss: "word" }],
      },
    ],
    rabbinic_notes: [],
    content_hash: "sha256:" + "0".repeat(64),
  };
  const study = parseStudyPayload(external);
  expect(study.id).toBe("external-test");
  expect(study.topics[0].passages[0].wordBridgeIds).toContain("w1");
  expect(study.wordBridges[0].relationshipType).toBe("canonical_allusion");
  expect(study.integrity).toBe("unverified");
});

test("validateStudyUrl enforces HTTPS and blocks private/loopback URLs", () => {
  expect(validateStudyUrl("https://example.org/study.osf.json").hostname).toBe("example.org");
  expect(() => validateStudyUrl("http://example.org/study.osf.json")).toThrow(/https/);
  expect(() => validateStudyUrl("https://localhost/study.osf.json")).toThrow(/Private/);
  expect(() => validateStudyUrl("https://127.0.0.1/study.osf.json")).toThrow(/Private/);
  expect(() => validateStudyUrl("javascript:alert(1)")).toThrow(/https/);
});
