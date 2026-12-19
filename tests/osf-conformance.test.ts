import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { canonicalize, contentHashStatus, loadStudy } from "../src/lib/osf";
import { sha256Hex } from "../src/lib/sha256";

const root = fileURLToPath(new URL("./fixtures/osf-conformance/", import.meta.url));

interface ExpectedCase {
  path: string;
  outcome: "pass" | "warn" | "fail";
  hash_status: string;
  semantic_errors: string[];
  json_pointers: string[];
}

interface Manifest {
  commit: string;
  files: Record<string, string>;
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}

test("the vendored OSF kit matches its manifest", () => {
  const manifest = JSON.parse(readFileSync(join(root, "MANIFEST.json"), "utf8")) as Manifest;
  expect(manifest.commit).toBe("0f5b9324629606a9fec6e2a20cd8514b2bc57f96");
  const files = walk(root).filter((path) => !path.endsWith("MANIFEST.json"));
  expect(Object.keys(manifest.files).sort()).toEqual(files.map((path) => relative(root, path).split("\\").join("/")).sort());
  for (const path of files) {
    const rel = relative(root, path).split("\\").join("/");
    const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
    expect(digest, rel).toBe(manifest.files[rel]);
  }
});

test("hash vectors match RFC 8785 canonical JSON", () => {
  const kit = JSON.parse(readFileSync(join(root, "hash-vectors.json"), "utf8")) as {
    vectors: Array<{ name: string; value: unknown; canonical: string; sha256: string }>;
  };
  expect(kit.vectors.length).toBeGreaterThan(0);
  for (const vector of kit.vectors) {
    const canonical = canonicalize(vector.value);
    expect(canonical, vector.name).toBe(vector.canonical);
    expect(sha256Hex(canonical), vector.name).toBe(vector.sha256);
  }
});

test("the explorer loader agrees with the vendored scripture-verify OSF conformance kit", async () => {
  const expected = JSON.parse(readFileSync(join(root, "expected.json"), "utf8")) as { cases: ExpectedCase[] };
  const cases = expected.cases.filter((item) => !item.path.startsWith("hash-vectors"));
  expect(cases.length).toBeGreaterThan(10);
  for (const item of cases) {
    const text = readFileSync(join(root, item.path), "utf8");
    const loaded = await loadStudy(text, "local");
    if (item.outcome === "fail") {
      expect(loaded.ok, item.path).toBe(false);
    } else {
      expect(loaded.ok, `${item.path} should be accepted`).toBe(true);
      if (loaded.ok && item.outcome === "warn") {
        expect(loaded.warnings.length, item.path).toBeGreaterThan(0);
      }
    }
    const pointers = loaded.ok ? loaded.warnings.map((issue) => issue.pointer) : loaded.issues.map((issue) => issue.pointer);
    for (const pointer of item.json_pointers) {
      expect(pointers, `${item.path} ${pointer}`).toContain(pointer);
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (data && typeof data === "object") {
      const status = contentHashStatus(text, data);
      const want = item.hash_status === "nonportable" ? "unhashable" : item.hash_status;
      if (want === "match" || want === "mismatch" || want === "legacy" || want === "unhashable" || want === "absent") {
        expect(status, item.path).toBe(want);
      }
    }
    if (!loaded.ok && (item.semantic_errors.includes("SV603") || item.semantic_errors.includes("SV604") || item.semantic_errors.includes("SV605"))) {
      const codes = new Set(loaded.issues.map((issue) => issue.code));
      for (const code of ["SV603", "SV604", "SV605"]) {
        if (item.semantic_errors.includes(code)) expect(codes.has(code), `${item.path} ${code}`).toBe(true);
      }
    }
  }

  const minimal = readFileSync(join(root, "valid/minimal.json"), "utf8");
  const plain = await loadStudy(minimal, "local");
  const withBom = await loadStudy(`\uFEFF${minimal}`, "local");
  const withTwoBoms = await loadStudy(`\uFEFF\uFEFF${minimal}`, "local");
  expect(plain.ok).toBe(true);
  expect(withBom.ok).toBe(plain.ok);
  expect(withTwoBoms.ok).toBe(false);
  if (plain.ok && withBom.ok) expect(withBom.study.contentHash).toBe(plain.study.contentHash);
}, 60_000);
