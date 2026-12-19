import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { evidenceHeadline, integrityLabel } from "../src/lib/evidence";
import { readBundledStudies } from "./bundled-studies";
import { canonicalContentHash, fetchStudyFromUrl, parseStudyPayload, rewriteGitHubBlobUrl } from "../src/lib/osf";
import { sha256Hex } from "../src/lib/sha256";

function fixture() {
  const payload = {
    osf_version: "1.0",
    id: "integrity-fixture",
    title: "Integrity Fixture",
    sources: [] as unknown[],
    evidence: {
      verifier: "scripture-verify",
      verifier_version: "2.0.0",
      dimensions: {
        reference_exists: "pass",
        quotation_match: "pass",
        lexical_occurrence: "pass",
        permissions_status: "pass",
        source_availability: "available",
      },
    },
    rights: {
      scripture_translation: "ASV",
      copyright_notice: "Public domain.",
    },
    passages: [{ id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." }],
    word_studies: [
      {
        id: "w1",
        title: "Word",
        relationship_type: "lexical_root",
        passage_ids: ["p1"],
        steps: [{ role: "hebrew", term: "davar", script: "דָּבָר", strong: "H1697", gloss: "word" }],
      },
    ],
    rabbinic_notes: [] as unknown[],
    content_hash: "",
  };
  payload.content_hash = canonicalContentHash(payload);
  return payload;
}

test("sha256 matches the empty-string and abc vectors", () => {
  expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("a matching content hash is verified and altered passage text is not", () => {
  const intact = fixture();
  const verified = parseStudyPayload(structuredClone(intact));
  expect(verified.integrity).toBe("self-consistent");
  expect(integrityLabel(verified)).toBe("Integrity: self-consistent");
  expect(evidenceHeadline(verified)).toBe("Evidence: checked");
  expect(integrityLabel(verified)).not.toContain("Verified with");
  expect(evidenceHeadline(verified)).not.toContain("Verified with");

  const altered = structuredClone(intact);
  altered.passages[0].text = "This passage text was altered.";
  const study = parseStudyPayload(altered);
  expect(study.integrity).toBe("unverified");
  expect(integrityLabel(study)).toBe("Integrity: unverified");
  expect(study.topics[0].passages[0].text).toBe("This passage text was altered.");
});

test("rejects unknown language roles instead of coercing them to Hebrew", () => {
  const payload = fixture();
  payload.word_studies[0].steps[0].role = "latin";
  expect(() => parseStudyPayload(payload)).toThrow(/Unknown language role "latin"/);
});

test("rejects unknown relationship types instead of coercing them to lexical_root", () => {
  const payload = fixture();
  payload.word_studies[0].relationship_type = "allegory";
  expect(() => parseStudyPayload(payload)).toThrow(/Unknown relationship type "allegory"/);
});

test("rejects unsupported OSF versions", () => {
  const payload = fixture() as { osf_version: string };
  payload.osf_version = "2.0";
  expect(() => parseStudyPayload(payload)).toThrow(/Unsupported OSF version "2\.0"/);
});

test("rejects malformed content hashes", () => {
  const payload = fixture();
  payload.content_hash = "sha256:not-a-hash";
  expect(() => parseStudyPayload(payload)).toThrow(/Malformed content_hash/);
  payload.content_hash = "md5:" + "ab".repeat(16);
  expect(() => parseStudyPayload(payload)).toThrow(/Malformed content_hash/);
});

test("built-in studies verify, and not_checked evidence is not called verified", () => {
  const studies = readBundledStudies();
  expect(studies.every((study) => study.integrity === "self-consistent")).toBe(true);
  const abrahamic = studies.find((study) => study.id === "abrahamic-covenant");
  expect(abrahamic?.evidence?.dimensions.quotation_match).toBe("not_checked");
  expect(evidenceHeadline(abrahamic!)).toBe("Evidence: not checked");
  expect(integrityLabel(abrahamic!)).toBe("Integrity: self-consistent");
});

test("rewrites GitHub blob URLs to raw.githubusercontent.com", () => {
  expect(
    rewriteGitHubBlobUrl(
      "https://github.com/tinashesydney/covenant-explorer/blob/main/data/studies/davidic-covenant.osf.json",
    ),
  ).toBe(
    "https://raw.githubusercontent.com/tinashesydney/covenant-explorer/main/data/studies/davidic-covenant.osf.json",
  );
  expect(rewriteGitHubBlobUrl("https://example.org/study.osf.json")).toBe("https://example.org/study.osf.json");
  expect(
    rewriteGitHubBlobUrl("https://github.com/tinashesydney/covenant-explorer/raw/main/data/examples/minimal.osf.json"),
  ).toBe("https://raw.githubusercontent.com/tinashesydney/covenant-explorer/main/data/examples/minimal.osf.json");
});

test("an aborted study fetch does not settle as a loaded study", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(fetchStudyFromUrl("https://example.com/study.osf.json", controller.signal)).rejects.toThrow(/abort/i);
});

test("the footer never claims scripture-verify verified a study", () => {
  const footer = readFileSync(new URL("../src/components/Footer.tsx", import.meta.url), "utf8");
  expect(footer).not.toContain("Verified with");
});
