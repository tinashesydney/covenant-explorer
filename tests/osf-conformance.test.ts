import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { contentHashStatus, loadStudy } from "../src/lib/osf";

const pin = "5ed8f6b9b89308a1b41acdc220c3bfb660df7ec5";
const root = process.env.SCRIPTURE_VERIFY_ROOT ?? "/tmp/scripture-verify";

function ensureKit(): void {
  const expected = `${root}/osf/v1/conformance/expected.json`;
  if (existsSync(expected)) return;
  execFileSync("git", ["clone", "--depth", "1", "https://github.com/tinashesydney/scripture-verify.git", root], {
    stdio: "ignore",
  });
  execFileSync("git", ["fetch", "--depth", "1", "origin", pin], { cwd: root, stdio: "ignore" });
  execFileSync("git", ["checkout", pin], { cwd: root, stdio: "ignore" });
}

interface ExpectedCase {
  path: string;
  outcome: "pass" | "warn" | "fail";
  hash_status: string;
  semantic_errors: string[];
  json_pointers: string[];
}

test("the explorer loader agrees with the scripture-verify OSF conformance kit", async () => {
  ensureKit();
  const expected = JSON.parse(readFileSync(`${root}/osf/v1/conformance/expected.json`, "utf8")) as {
    cases: ExpectedCase[];
  };
  const cases = expected.cases.filter((item) => !item.path.startsWith("hash-vectors"));
  expect(cases.length).toBeGreaterThan(10);
  for (const item of cases) {
    const text = readFileSync(`${root}/osf/v1/conformance/${item.path}`, "utf8");
    const loaded = await loadStudy(text, "local");
    if (item.outcome === "fail") {
      expect(loaded.ok, item.path).toBe(false);
    } else {
      expect(loaded.ok, `${item.path} should be accepted`).toBe(true);
      if (loaded.ok && item.outcome === "warn") {
        expect(loaded.warnings.length, item.path).toBeGreaterThan(0);
      }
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

  const minimal = readFileSync(`${root}/osf/v1/conformance/valid/minimal.json`, "utf8");
  const plain = await loadStudy(minimal, "local");
  const withBom = await loadStudy(`\uFEFF${minimal}`, "local");
  expect(plain.ok).toBe(true);
  expect(withBom.ok).toBe(plain.ok);
  if (plain.ok && withBom.ok) expect(withBom.study.contentHash).toBe(plain.study.contentHash);
});
