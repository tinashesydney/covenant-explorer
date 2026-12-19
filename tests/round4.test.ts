import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { shareBlockReason, shareableStudyUrl } from "../src/lib/cite";
import { explainIssue, verifyCommand } from "../src/components/ValidationPanel";
import { osfGzFromHash, stateFromHash, stateToHash } from "../src/lib/explore";
import { canonicalContentHash, loadStudy, parseStudyPayload } from "../src/lib/osf";
import {
  decodeBase64Url,
  decompressGzipCapped,
  jsonContainerDepth,
  MAX_JSON_DEPTH,
} from "../src/lib/osf-semantics";
import type { Study } from "../src/types";
import { readBundledStudies } from "./bundled-studies";

function document(mutate?: (payload: Record<string, unknown>) => void): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    osf_version: "1.0",
    id: "round4-fixture",
    title: "Round 4 fixture",
    sources: [],
    evidence: {
      verifier: "scripture-verify",
      verifier_version: "2.5.0",
      dimensions: {
        reference_exists: "pass",
        quotation_match: "not_checked",
        lexical_occurrence: "pass",
        permissions_status: "pass",
        source_availability: "offline_snapshot",
      },
    },
    rights: { scripture_translation: "ASV", copyright_notice: "Public domain." },
    passages: [
      { id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." },
      { id: "p2", reference: "John 1:2", book: "John", text: "The same was in the beginning with God." },
    ],
    word_studies: [],
    rabbinic_notes: [],
    content_hash: "",
  };
  mutate?.(payload);
  payload.content_hash = canonicalContentHash(payload);
  return payload;
}

test("duplicate passage ids are rejected with every pointer before they can collapse", async () => {
  const payload = document((draft) => {
    const passages = draft.passages as Array<{ id: string }>;
    passages[1].id = "p1";
  });
  expect(canonicalContentHash(payload)).toBe(payload.content_hash);
  expect(() => parseStudyPayload(structuredClone(payload))).toThrow(/Duplicate OSF id "p1"/);
  const result = await loadStudy(JSON.stringify(payload), "local");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.banner).not.toMatch(/self-consistent/);
  const pointers = result.issues.filter((issue) => issue.code === "SV604").map((issue) => issue.pointer);
  expect(pointers).toEqual(["/passages/1"]);
});

test("a reference into the wrong collection names every pointer", async () => {
  const payload = document((draft) => {
    const passages = draft.passages as Array<Record<string, unknown>>;
    passages[0].word_bridge_ids = ["p1"];
    draft.word_studies = [
      {
        id: "w1",
        title: "Word",
        relationship_type: "lexical_root",
        passage_ids: ["w1"],
        steps: [{ role: "hebrew", term: "davar", strong: "H1697", gloss: "word" }],
      },
    ];
  });
  const result = await loadStudy(JSON.stringify(payload), "local");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  const pointers = result.issues.filter((issue) => issue.code === "SV603").map((issue) => issue.pointer);
  expect(pointers).toContain("/passages/0/word_bridge_ids/0");
  expect(pointers).toContain("/word_studies/0/passage_ids/0");
  expect(explainIssue(result.issues.find((issue) => issue.code === "SV603")!)).toMatch(/wrong collection/);
});

test("passages with no topics stay under Unassigned", async () => {
  const payload = document((draft) => {
    draft.topics = [];
  });
  const before = JSON.stringify(payload);
  const study = parseStudyPayload(JSON.parse(before));
  expect(JSON.stringify(payload)).toBe(before);
  expect(study.topics.map((topic) => topic.title)).toEqual(["Unassigned"]);
  expect(study.topics[0]?.passages.map((passage) => passage.id)).toEqual(["p1", "p2"]);
  const loaded = await loadStudy(before, "local");
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) return;
  expect(loaded.study.topics[0]?.passages).toHaveLength(2);
});

test("non-portable integers are rejected and portable edges are kept", async () => {
  const tooBig = JSON.stringify(document()).replace(
    '"content_hash"',
    '"counters":{"too_big":9007199254740992,"neg":-9007199254740992},"content_hash"',
  );
  const rejected = await loadStudy(tooBig, "local");
  expect(rejected.ok).toBe(false);
  if (!rejected.ok) {
    const pointers = rejected.issues.filter((issue) => issue.code === "SV605").map((issue) => issue.pointer);
    expect(pointers).toEqual(["/counters/too_big", "/counters/neg"]);
    expect(explainIssue(rejected.issues[0]!)).toMatch(/2\^53/);
  }

  const edge = document((draft) => {
    draft.counters = { edge: 9007199254740991 };
  });
  expect((await loadStudy(JSON.stringify(edge), "local")).ok).toBe(true);
  const scientific = JSON.stringify(edge).replace('"edge":9007199254740991', '"edge":1e+16');
  const scientificLoad = await loadStudy(scientific, "local");
  expect(scientificLoad.ok).toBe(false);
  if (!scientificLoad.ok) {
    expect(scientificLoad.issues.some((issue) => issue.code === "SV605" && issue.pointer === "/counters/edge")).toBe(true);
  }
});

test("one leading UTF-8 BOM is ignored and duplicate object keys are rejected", async () => {
  const body = JSON.stringify(document());
  const plain = await loadStudy(body, "local");
  const bom = await loadStudy(`\uFEFF${body}`, "local");
  expect(plain.ok).toBe(true);
  expect(bom.ok).toBe(true);
  if (plain.ok && bom.ok) {
    expect(bom.study.title).toBe(plain.study.title);
    expect(bom.study.integrity).toBe(plain.study.integrity);
  }

  const text = body.replace('"id":"round4-fixture"', '"id":"round4-fixture","id":"other"');
  const duplicate = await loadStudy(text, "local");
  expect(duplicate.ok).toBe(false);
  if (!duplicate.ok) {
    expect(duplicate.issues.some((issue) => issue.pointer === "/id" && /Duplicate JSON object key/.test(issue.message))).toBe(true);
  }
});

test("a topic_id that names nothing is a dangling reference", async () => {
  const payload = document((draft) => {
    const passages = draft.passages as Array<Record<string, unknown>>;
    passages[0].topic_id = "missing-topic";
    draft.topics = [{ id: "real", number: "01", title: "Real" }];
  });
  const result = await loadStudy(JSON.stringify(payload), "local");
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.issues.some((issue) => issue.code === "SV603" && issue.pointer === "/passages/0/topic_id")).toBe(true);
  }
});

test("non-NFC text warns and still opens", async () => {
  const payload = document((draft) => {
    const passages = draft.passages as Array<{ text: string }>;
    passages[0].text = "cafe\u0301";
  });
  const result = await loadStudy(JSON.stringify(payload), "local");
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.study.integrity).toBe("self-consistent");
  expect(result.study.topics[0]?.passages[0]?.text).toBe("cafe\u0301");
  expect(result.warnings.some((issue) => issue.code === "SV607" && issue.pointer === "/passages/0/text")).toBe(true);
  expect(explainIssue(result.warnings[0]!)).toMatch(/Normalise/);
});

test("nesting deeper than 32 levels is rejected before parse", async () => {
  const braced = `{"text":"${"{".repeat(80)}"}`;
  expect(jsonContainerDepth(braced)).toBe(1);
  const deep = `${"[".repeat(MAX_JSON_DEPTH + 1)}0${"]".repeat(MAX_JSON_DEPTH + 1)}`;
  expect(jsonContainerDepth(deep)).toBe(MAX_JSON_DEPTH + 1);
  const started = performance.now();
  const result = await loadStudy(deep, "local");
  expect(performance.now() - started).toBeLessThan(1000);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.banner).toMatch(/32/);
    expect(result.issues[0]?.code).toBe("SV605");
  }
  const wide = `${"[".repeat(20000)}0${"]".repeat(20000)}`;
  const wideResult = await loadStudy(wide, "local");
  expect(wideResult.ok).toBe(false);
  if (!wideResult.ok) expect(wideResult.banner).toMatch(/32/);
});

test("gzip decompression stops at the 5 MB ceiling and round-trips a real study", async () => {
  const bomb = gzipSync(Buffer.alloc(5_000_001, 0x61));
  await expect(decompressGzipCapped(new Uint8Array(bomb))).rejects.toThrow(/5 MB/);
  const payload = document();
  const text = JSON.stringify(payload);
  const encoded = Buffer.from(gzipSync(Buffer.from(text))).toString("base64url");
  const decoded = await decompressGzipCapped(decodeBase64Url(encoded));
  expect(decoded).toBe(text);
  const loaded = await loadStudy(decoded, "local", { embedded: true });
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) return;
  expect(loaded.study.embedded).toBe(true);
  expect(loaded.study.topics[0]?.passages).toHaveLength(2);
});

test("share links stay deterministic and unverified studies are not shared", () => {
  const davidic = readBundledStudies().find((study) => study.id === "davidic-covenant");
  expect(davidic).toBeTruthy();
  const hash = stateToHash(
    {
      topicId: "messianic-echo",
      passageId: "luke-1-32-33",
      query: "throne",
      book: null,
      locationId: null,
      layer: "map",
    },
    davidic!.id,
    "H4sIAAAA",
  );
  expect(hash).toBe(
    "#study=davidic-covenant&passage=luke-1-32-33&q=throne&layer=map&topic=messianic-echo&osf-gz=H4sIAAAA",
  );
  expect(hash.startsWith("#osf-gz=")).toBe(false);
  expect(osfGzFromHash(hash)).toBe("H4sIAAAA");
  const restored = stateFromHash(davidic!, hash);
  expect(restored.passageId).toBe("luke-1-32-33");
  expect(restored.query).toBe("throne");
  expect(restored.layer).toBe("map");
  expect(stateFromHash(davidic!, "#osf-gz=H4sIAAAA").layer).toBe("scripture");

  const remote = {
    ...davidic!,
    origin: "remote" as const,
    sourceUrl: "https://example.org/davidic.osf.json",
    integrity: "self-consistent" as const,
  } satisfies Study;
  const share = shareableStudyUrl("https://explorer.example/", remote, hash);
  const parsed = new URL(share ?? "");
  expect(parsed.searchParams.get("study")).toBe(remote.sourceUrl);
  expect(parsed.searchParams.get("sha256")).toBe(remote.contentHash?.replace(/^sha256:/, ""));
  expect(parsed.hash).toContain("passage=luke-1-32-33");
  expect(parsed.hash).toContain("q=throne");
  expect(parsed.hash).toContain("layer=map");

  const unverified = { ...remote, integrity: "unverified" as const };
  expect(shareableStudyUrl("https://explorer.example/", unverified, hash)).toBeNull();
  expect(shareBlockReason(unverified)).toMatch(/does not match its bytes/);
  expect(shareBlockReason({ ...remote, contentHash: undefined, integrity: "unverified" })).toMatch(/no content hash/);
  expect(shareBlockReason({ ...remote, origin: "local", embedded: true })).toMatch(/payload/);
  expect(shareBlockReason({ ...remote, origin: "local", embedded: true, osfGz: "H4sIAAAA" })).toBeNull();
});

test("plain-language diagnostics include the scripture-verify command", () => {
  expect(verifyCommand("my study.osf.json")).toBe("scripture-verify osf validate 'my study.osf.json' --verify-hash");
  expect(explainIssue({ pointer: "/content_hash", message: "mismatch", line: 1, column: 1, expected: "sha256:ab", code: "SV602", snippet: "sha256:ab" })).toMatch(
    /does not match the study bytes/,
  );
  const source = readFileSync(new URL("../src/lib/generated/osf-validator.js", import.meta.url), "utf8");
  expect(source).toContain("function ucs2length");
  expect(source).not.toContain("ajv/dist/runtime");
  expect(source).not.toContain("require(");
});
