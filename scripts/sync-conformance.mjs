#!/usr/bin/env node
/**
 * Refresh tests/fixtures/osf-conformance from a scripture-verify commit.
 * npm test does not run this script and does not clone anything.
 *
 * Usage: npm run sync:conformance -- <40-character commit>
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const commit = process.argv[2] ?? "";
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error("Usage: npm run sync:conformance -- <40-character commit>");
  process.exit(1);
}

const repo = fileURLToPath(new URL("..", import.meta.url));
const dest = join(repo, "tests/fixtures/osf-conformance");
const checkout = mkdtempSync(join(tmpdir(), "scripture-verify-"));

try {
  execFileSync("git", ["clone", "--depth", "1", "https://github.com/tinashesydney/scripture-verify.git", checkout], {
    stdio: "inherit",
  });
  execFileSync("git", ["fetch", "--depth", "1", "origin", commit], { cwd: checkout, stdio: "inherit" });
  execFileSync("git", ["checkout", "--detach", "FETCH_HEAD"], { cwd: checkout, stdio: "inherit" });
  const actual = execFileSync("git", ["rev-parse", "HEAD"], { cwd: checkout, encoding: "utf8" }).trim();
  if (actual !== commit) {
    console.error(`Fetched ${actual}, expected ${commit}`);
    process.exit(1);
  }
  const source = join(checkout, "osf/v1/conformance");
  rmSync(dest, { recursive: true, force: true });
  cpSync(source, dest, { recursive: true });

  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else {
        const rel = relative(dest, path).split("\\").join("/");
        files[rel] = createHash("sha256").update(readFileSync(path)).digest("hex");
      }
    }
  };
  walk(dest);
  const manifest = {
    upstream: "https://github.com/tinashesydney/scripture-verify",
    commit,
    license: "MIT",
    path: "osf/v1/conformance",
    note: "Vendored so covenant-explorer tests never clone scripture-verify. Refresh with npm run sync:conformance.",
    files,
  };
  writeFileSync(join(dest, "MANIFEST.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Vendored ${Object.keys(files).length} conformance files at ${commit}`);
} finally {
  rmSync(checkout, { recursive: true, force: true });
}
