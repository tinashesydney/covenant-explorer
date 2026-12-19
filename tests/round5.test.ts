import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { noticeSegments, httpsOutboundUrl } from "../src/components/OutboundLink";
import { explainIssue, shellSingleQuote, verifyCommand } from "../src/components/ValidationPanel";
import { explorerAddress, shareableStudyUrl, shareBlockReason } from "../src/lib/cite";
import { conflictingStudySelectors, passagePool, searchPassageIds, studyViewHash } from "../src/lib/explore";
import {
  canonicalContentHash,
  contentHashHex,
  loadStudy,
  resetValidationWork,
  responseIsRedirect,
  VALIDATION_ROW_CAP,
  validationSnippetCount,
} from "../src/lib/osf";
import { duplicateKeyFindings, isNonportableIntegerToken, textFromStudyBytes } from "../src/lib/osf-semantics";
import { canonicalize } from "../src/lib/osf";

function document(mutate?: (payload: Record<string, unknown>) => void): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    osf_version: "1.0",
    id: "round5-fixture",
    title: "Round 5 fixture",
    sources: [],
    evidence: {
      verifier: "scripture-verify",
      verifier_version: "3.0.0",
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
      copyright_notice: "Public domain. www.Lockman.org",
      license: "MIT",
      publisher_profile: "public-domain",
    },
    passages: [{ id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." }],
    word_studies: [],
    rabbinic_notes: [],
    ancient_parallels: [],
    locations: [],
    content_hash: "",
  };
  mutate?.(payload);
  payload.content_hash = canonicalContentHash(payload);
  return payload;
}

test("optional source_url is omitted when absent and an empty string is rejected", async () => {
  const omitted = document();
  const opened = await loadStudy(JSON.stringify(omitted), "local");
  expect(opened.ok).toBe(true);

  const empty = document((draft) => {
    draft.ancient_parallels = [{ id: "ap-1", title: "Parallel", citation: "—", tradition: "—", summary: "None", source_url: "" }];
  });
  const rejected = await loadStudy(JSON.stringify(empty), "local");
  expect(rejected.ok).toBe(false);
  if (!rejected.ok) {
    expect(rejected.issues.some((issue) => issue.pointer === "/ancient_parallels/0/source_url")).toBe(true);
    expect(rejected.issues.map((issue) => issue.message).join(" ")).toMatch(/omit this optional property/i);
  }

  const blank = document((draft) => {
    draft.ancient_parallels = [{ id: "ap-1", title: "Parallel", citation: "—", tradition: "—", summary: "None", source_url: "   " }];
  });
  expect((await loadStudy(JSON.stringify(blank), "local")).ok).toBe(false);
  const missing = document((draft) => {
    draft.ancient_parallels = [{ id: "ap-1", title: "Parallel", citation: "—", tradition: "—", summary: "None", source_url: null }];
  });
  expect((await loadStudy(JSON.stringify(missing), "local")).ok).toBe(false);
});

test("share links keep an embedded payload and a remote pin after the study is reselected", async () => {
  const payload = document();
  const text = JSON.stringify(payload);
  const gz = Buffer.from(gzipSync(Buffer.from(text))).toString("base64url");
  const loaded = await loadStudy(text, "local", { embedded: true, osfGz: gz });
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) return;
  const state = {
    topicId: loaded.study.topics[0]?.id ?? null,
    passageId: loaded.study.topics[0]?.passages[0]?.id ?? null,
    query: "Word",
    book: null,
    locationId: null,
    layer: "words" as const,
  };
  const hash = studyViewHash(loaded.study, state);
  expect(hash).toContain("osf-gz=");
  expect(hash).not.toContain("study=");
  const share = shareableStudyUrl("https://explorer.example/workspace?study=https%3A%2F%2Fexample.org%2Fold.json", loaded.study, "#passage=lost");
  expect(share).toBeTruthy();
  const parsed = new URL(share ?? "");
  expect(parsed.searchParams.get("study")).toBeNull();
  const params = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  expect(params.get("osf-gz")).toBe(gz);
  expect(params.get("passage")).toBe("lost");
  expect(shareBlockReason({ ...loaded.study, osfGz: undefined })).toMatch(/payload/);

  const remote = {
    ...loaded.study,
    origin: "remote" as const,
    embedded: false,
    osfGz: undefined,
    sourceUrl: "https://cdn.example.org/studies/round5.osf.json",
    integrity: "self-consistent" as const,
  };
  const remoteShare = shareableStudyUrl("https://explorer.example/", remote, "#passage=p1&q=Word&layer=words");
  const remoteUrl = new URL(remoteShare ?? "");
  expect(remoteUrl.searchParams.get("study")).toBe(remote.sourceUrl);
  expect(remoteUrl.searchParams.get("sha256")).toBe(contentHashHex(remote.contentHash ?? ""));
  expect(remoteUrl.hash).toContain("passage=p1");
  expect(remoteUrl.hash).toContain("q=Word");
  expect(remoteUrl.hash).toContain("layer=words");
  const address = explorerAddress("https://explorer.example/?study=https%3A%2F%2Fold.example%2Fa.json&sha256=abcd", remote, "#passage=p1");
  expect(address).toContain("study=https%3A%2F%2Fcdn.example.org%2Fstudies%2Fround5.osf.json");
  expect(address).not.toContain("old.example");
  expect(conflictingStudySelectors("?study=https://example.org/a.json", "#osf-gz=abc")).toBe(true);
  expect(conflictingStudySelectors("", "#osf-gz=abc")).toBe(false);
});

test("SV604 is global, including the study id and ids in different collections", async () => {
  const rootClash = document((draft) => {
    const passages = draft.passages as Array<{ id: string }>;
    passages[0].id = "round5-fixture";
  });
  const rootResult = await loadStudy(JSON.stringify(rootClash), "local");
  expect(rootResult.ok).toBe(false);
  if (!rootResult.ok) {
    expect(rootResult.issues.some((issue) => issue.code === "SV604" && issue.pointer === "/passages/0")).toBe(true);
    expect(explainIssue(rootResult.issues.find((issue) => issue.code === "SV604")!)).toMatch(/study id/);
  }

  const cross = document((draft) => {
    draft.ancient_parallels = [{ id: "p1", title: "Same id", citation: "—", tradition: "—", summary: "Cross collection" }];
  });
  const crossResult = await loadStudy(JSON.stringify(cross), "local");
  expect(crossResult.ok).toBe(false);
  if (!crossResult.ok) {
    expect(crossResult.issues.some((issue) => issue.code === "SV604")).toBe(true);
  }
});

test("a nested duplicate key keeps its full pointer and the second occurrence", async () => {
  const text = `{
  "passages": [
    { "id": "p1", "id": "other" }
  ]
}`;
  const findings = duplicateKeyFindings(text);
  expect(findings.some((finding) => finding.pointer === "/passages/0/id")).toBe(true);
  const loaded = await loadStudy(text, "local");
  expect(loaded.ok).toBe(false);
  if (!loaded.ok) {
    const issue = loaded.issues.find((item) => item.pointer === "/passages/0/id");
    const line = text.split("\n").find((row) => row.includes('"id"')) ?? "";
    expect(issue?.column).toBeGreaterThan(line.indexOf('"id"') + 1);
  }
});

test("non-portable integral floats and huge exponents are SV605, and safe edges are not", () => {
  expect(isNonportableIntegerToken("9007199254740991")).toBe(false);
  expect(isNonportableIntegerToken("9007199254740992")).toBe(true);
  expect(isNonportableIntegerToken("9007199254740992.0")).toBe(true);
  expect(isNonportableIntegerToken("1e20")).toBe(true);
  expect(isNonportableIntegerToken("1e400")).toBe(true);
  expect(isNonportableIntegerToken("1e+16")).toBe(true);
  expect(isNonportableIntegerToken("-1e16")).toBe(true);
  expect(isNonportableIntegerToken("32.0")).toBe(false);
  expect(isNonportableIntegerToken("-0.0")).toBe(false);
  expect(isNonportableIntegerToken("1e-7")).toBe(false);
  expect(isNonportableIntegerToken("1.5")).toBe(false);
});

test("1e400 and 9007199254740992.0 fail closed, including inside evidence", async () => {
  for (const literal of ["1e400", "9007199254740992.0", "1e20"]) {
    const body = JSON.stringify(document()).replace('"verifier":"scripture-verify"', `"verifier":"scripture-verify","extra":${literal}`);
    const result = await loadStudy(body, "local");
    expect(result.ok, literal).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.code === "SV605" && issue.pointer === "/evidence/extra"), literal).toBe(true);
      expect(result.totalIssues).toBeGreaterThan(0);
    }
  }
});

test("a bare content hash matches the prefixed digest and is not rewritten", async () => {
  const payload = document();
  const prefixed = String(payload.content_hash);
  payload.content_hash = contentHashHex(prefixed);
  const text = JSON.stringify(payload);
  expect(text).not.toContain(`"content_hash":"${prefixed}"`);
  const loaded = await loadStudy(text, "local");
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) return;
  expect(loaded.study.integrity).toBe("self-consistent");
  expect(loaded.study.contentHash).toBe(contentHashHex(prefixed));
});

test("RFC 8785 orders a supplementary-plane key before a high BMP key", () => {
  const bmp = "\uFB33";
  const astral = "\u{10900}";
  expect(astral < bmp).toBe(true);
  const canonical = canonicalize({ [bmp]: "bmp", [astral]: "astral" });
  expect(canonical.indexOf(JSON.stringify(astral))).toBeLessThan(canonical.indexOf(JSON.stringify(bmp)));
  expect(canonicalize(-0)).toBe("0");
});

test("byte and text loaders strip exactly one leading BOM", async () => {
  const payload = document();
  const text = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(`\uFEFF${text}`);
  const decoded = await textFromStudyBytes(bytes);
  expect(decoded.startsWith("\uFEFF")).toBe(true);
  const once = await loadStudy(decoded, "local");
  const twice = await loadStudy(`\uFEFF${decoded}`, "local");
  expect(once.ok).toBe(true);
  expect(twice.ok).toBe(false);
});

test("five hundred semantic findings report the total and locate at most fifty snippets", async () => {
  const payload = document((draft) => {
    draft.passages = Array.from({ length: 501 }, () => ({
      id: "same-id",
      reference: "John 1:1",
      book: "John",
      text: "In the beginning was the Word.",
    }));
  });
  resetValidationWork();
  const result = await loadStudy(JSON.stringify(payload), "local");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.totalIssues).toBe(500);
  expect(result.issues).toHaveLength(VALIDATION_ROW_CAP);
  expect(validationSnippetCount()).toBeLessThanOrEqual(VALIDATION_ROW_CAP);
  expect(result.issues.every((issue) => issue.code === "SV604")).toBe(true);
});

test("passage and location links are reciprocal in memory", async () => {
  const forward = document((draft) => {
    draft.locations = [{ id: "place-1", ancient_name: "Salem", modern_name: "Jerusalem", country: "—", passage_ids: ["p1"] }];
  });
  const inverse = document((draft) => {
    const passages = draft.passages as Array<Record<string, unknown>>;
    passages[0].location_ids = ["place-1"];
    draft.locations = [{ id: "place-1", ancient_name: "Salem", modern_name: "Jerusalem", country: "—" }];
  });
  const both = document((draft) => {
    const passages = draft.passages as Array<Record<string, unknown>>;
    passages[0].location_ids = ["place-1"];
    draft.locations = [{ id: "place-1", ancient_name: "Salem", modern_name: "Jerusalem", country: "—", passage_ids: ["p1"] }];
  });
  const state = { topicId: null, passageId: null, query: "", book: null, locationId: "place-1", layer: "map" as const };
  const ids = async (payload: Record<string, unknown>) => {
    const loaded = await loadStudy(JSON.stringify(payload), "local");
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return [];
    const pool = passagePool(loaded.study, state).map((passage) => passage.id);
    const found = searchPassageIds(loaded.study, "Salem");
    expect([...found].sort()).toEqual(["p1"]);
    return pool;
  };
  const forwardIds = await ids(forward);
  const inverseIds = await ids(inverse);
  const bothIds = await ids(both);
  expect(forwardIds).toEqual(["p1"]);
  expect(inverseIds).toEqual(forwardIds);
  expect(bothIds).toEqual(forwardIds);
  expect(new Set(bothIds).size).toBe(bothIds.length);
});

test("redirects are refused, including an opaque browser redirect", () => {
  expect(responseIsRedirect({ status: 302, type: "default" })).toBe(true);
  expect(responseIsRedirect({ status: 0, type: "opaqueredirect" })).toBe(true);
  expect(responseIsRedirect({ status: 200, type: "basic" })).toBe(false);
});

test("only https notices become links, and filenames keep their real characters", () => {
  const notice = "Used by permission. www.Lockman.org. See https://example.org/rights.";
  const parts = noticeSegments(notice);
  expect(parts.map((part) => part.text).join("")).toBe(notice);
  expect(parts.find((part) => part.text === "www.Lockman.org")?.href).toBe("https://www.lockman.org/");
  expect(parts.find((part) => part.text.startsWith("https://example.org"))?.href).toBe("https://example.org/rights.");
  expect(httpsOutboundUrl("javascript:alert(1)")).toBeNull();
  expect(httpsOutboundUrl("")).toBeNull();
  expect(httpsOutboundUrl("http://example.org/note")).toBeNull();
  expect(verifyCommand("my study.osf.json")).toBe("scripture-verify osf validate 'my study.osf.json' --verify-hash");
  expect(verifyCommand("o'brien σπουδή.osf.json")).toBe(
    `scripture-verify osf validate ${shellSingleQuote("o'brien σπουδή.osf.json")} --verify-hash`,
  );
  expect(explainIssue({ pointer: "/content_hash", message: "mismatch", line: 1, column: 1, expected: "sha256:ab", code: "SV602", snippet: "sha256:ab" })).toMatch(
    /does not match the study bytes/,
  );
  expect(explainIssue({ pointer: "/", message: "Lone UTF-16 surrogate is not portable JSON at /.", line: 1, column: 1, expected: null, code: "SV605" })).toMatch(
    /surrogate/,
  );
});

test("the flagship compiler cannot overwrite the canonical study", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const canonical = fileURLToPath(new URL("../data/studies/solomon-4-prosperity.json", import.meta.url));
  const before = createHash("sha256").update(readFileSync(canonical)).digest("hex");
  const result = spawnSync("python3", ["scripts/compile-flagship.py", "--dest", "data/studies/solomon-4-prosperity.json"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(result.status).not.toBe(0);
  expect(`${result.stdout}\n${result.stderr}`).toMatch(/Refusing to write/);
  const after = createHash("sha256").update(readFileSync(canonical)).digest("hex");
  expect(after).toBe(before);
});
