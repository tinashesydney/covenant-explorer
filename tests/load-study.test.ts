import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { evidenceHeadline } from "../src/lib/evidence";
import { passagePool, stateForIncomingStudy, stateFromHash } from "../src/lib/explore";
import { canonicalContentHash, loadStudy, MAX_STUDY_BYTES, parseStudyPayload, readResponseTextCapped } from "../src/lib/osf";
import { readBundledStudies } from "./bundled-studies";

const minimalExternal = {
  osf_version: "1.0",
  id: "external-test",
  title: "External OSF Study",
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
  rights: { scripture_translation: "ASV", copyright_notice: "Public domain." },
  passages: [{ id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." }],
  word_studies: [] as unknown[],
  rabbinic_notes: [] as unknown[],
  content_hash: "",
};

test("a non-OSF document such as package.json does not become a study", async () => {
  const text = JSON.stringify({ name: "covenant-explorer", version: "2.3.0", private: true });
  const result = await loadStudy(text, "remote");
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.banner).toMatch(/not an Open Study Format/);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues[0]?.pointer).toBeTruthy();
    expect(result.issues.some((issue) => issue.line != null)).toBe(true);
  }
});

test("external studies are namespaced and a matching pin is labelled pin verified", async () => {
  const payload = structuredClone(minimalExternal);
  payload.content_hash = canonicalContentHash(payload);
  const text = JSON.stringify(payload);
  const loaded = await loadStudy(text, "remote", {
    sourceUrl: "https://example.org/study.osf.json",
    pin: payload.content_hash,
  });
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) return;
  expect(loaded.study.id).toBe(`ext:${payload.content_hash.slice("sha256:".length, "sha256:".length + 12)}:external-test`);
  expect(loaded.study.originalId).toBe("external-test");
  expect(loaded.study.sourceHost).toBe("example.org");
  expect(loaded.study.integrity).toBe("pin-verified");
  expect(loaded.study.rabbinicVerified).toBe(false);
  expect(evidenceHeadline(loaded.study)).toBe("Evidence: claimed by file");
  expect(evidenceHeadline(loaded.study)).not.toBe("Evidence: checked");
});

test("only a built-in study can be marked rabbinic verified", async () => {
  const payload = structuredClone(minimalExternal);
  payload.content_hash = canonicalContentHash(payload);
  const text = JSON.stringify(payload);
  const builtin = await loadStudy(text, "builtin");
  const local = await loadStudy(text, "local");
  expect(builtin.ok && builtin.study.rabbinicVerified).toBe(true);
  expect(local.ok && local.study.rabbinicVerified).toBe(false);
  if (local.ok) expect(evidenceHeadline(local.study)).toBe("Evidence: claimed by file");
});

test("a sha256 pin mismatch blocks the load", async () => {
  const payload = structuredClone(minimalExternal);
  payload.content_hash = canonicalContentHash(payload);
  const result = await loadStudy(JSON.stringify(payload), "local", { pin: "ab".repeat(32) });
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.banner).toMatch(/pin does not match/);
    expect(result.issues[0]?.pointer).toBe("/content_hash");
    expect(result.issues[0]?.expected).toBe(`sha256:${"ab".repeat(32)}`);
  }
});

test("a valid study with no topics opens on its passages", () => {
  const payload = structuredClone(minimalExternal);
  delete (payload as { content_hash?: string }).content_hash;
  const before = JSON.stringify(payload);
  const study = parseStudyPayload(payload);
  expect(JSON.stringify(payload)).toBe(before);
  expect(study.topics).toHaveLength(1);
  expect(study.topics[0]?.id).toBe("unassigned");
  expect(study.topics[0]?.passages[0]?.topicId).toBe("unassigned");
  const opened = stateFromHash(study, "");
  expect(opened.passageId).toBe("p1");
  expect(passagePool(study, opened)).toHaveLength(1);
});

test("a real topic named unassigned does not absorb topic-less passages", () => {
  const payload = {
    osf_version: "1.0",
    id: "collision",
    title: "Collision",
    passages: [
      { id: "kept", topic_id: "unassigned", reference: "John 1:1", book: "John", text: "Kept." },
      { id: "loose", reference: "John 1:2", book: "John", text: "Loose." },
    ],
    topics: [{ id: "unassigned", number: "01", title: "Already used" }],
  };
  const before = JSON.stringify(payload);
  const study = parseStudyPayload(payload);
  expect(JSON.stringify(payload)).toBe(before);
  const real = study.topics.find((topic) => topic.id === "unassigned");
  const loose = study.topics.find((topic) => topic.id === "unassigned-2");
  expect(real?.passages.map((passage) => passage.id)).toEqual(["kept"]);
  expect(loose?.passages.map((passage) => passage.id)).toEqual(["loose"]);
  expect(loose?.passages[0]?.topicId).toBe("unassigned-2");
  expect(payload.passages[1]).not.toHaveProperty("topicId");
});

test("minimal OSF passages without a topic are Unassigned and blank links stay blank", async () => {
  const text = readFileSync(new URL("../data/examples/minimal.osf.json", import.meta.url), "utf8");
  const result = await loadStudy(text, "local");
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.study.topics.some((topic) => topic.title === "Unassigned")).toBe(true);
  expect(result.study.topics.find((topic) => topic.title === "Unassigned")?.passages[0]?.id).toBe("jn-1-1");
  expect(result.study.ancientParallels[0]?.sourceUrl).toBe("");
  expect(result.study.locations[0]?.identification).toBe("");
  expect(result.study.rabbinicVerified).toBe(false);
  expect(result.study.id.startsWith("ext:")).toBe(true);
});

test("a remote body larger than 5 MB stops reading", async () => {
  const chunk = new Uint8Array(1024 * 1024);
  let pulls = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      if (pulls > 8) controller.close();
      else controller.enqueue(chunk);
    },
  });
  await expect(readResponseTextCapped(new Response(stream))).rejects.toThrow(/5 MB/);
  expect(pulls).toBeLessThanOrEqual(6);
  expect(MAX_STUDY_BYTES).toBe(5_000_000);
});

test("remote load keeps a requested passage instead of resetting to the first one", () => {
  const davidic = readBundledStudies().find((study) => study.id === "davidic-covenant");
  expect(davidic).toBeTruthy();
  const kept = stateForIncomingStudy(davidic!, "#passage=luke-1-32-33", true);
  expect(kept.passageId).toBe("luke-1-32-33");
  const reset = stateForIncomingStudy(davidic!, "#passage=luke-1-32-33", false);
  expect(reset.passageId).toBe("2sam-7-11-16");
});

test("parseStudyPayload refuses a legacy object instead of inventing a study", () => {
  expect(() => parseStudyPayload({ id: "package", title: "not a study", topics: [] })).toThrow(/not an Open Study Format/);
});
