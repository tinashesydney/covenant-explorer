import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const workflows = readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((name) => name.endsWith(".yml"));

test("third-party GitHub Actions are pinned to a commit with a version comment", () => {
  expect(workflows.length).toBeGreaterThan(0);
  for (const name of workflows) {
    const text = readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
    const uses = text.matchAll(/^\s*-?\s*uses:\s*(\S+)(?:\s+#\s*(\S+))?/gm);
    for (const match of uses) {
      const spec = match[1] ?? "";
      if (spec.startsWith("./") || spec.startsWith("docker://")) continue;
      expect(spec, `${name} uses ${spec}`).toMatch(/^[\w.-]+\/[\w.-]+\/?[\w.-]*@[0-9a-f]{40}$/);
      expect(match[2], `${name} ${spec} needs a # vX.Y.Z comment`).toMatch(/^v\d+\.\d+\.\d+$/);
    }
  }
});

test("GitHub Pages stays manual", () => {
  const text = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  expect(text).toMatch(/workflow_dispatch:/);
  expect(text).not.toMatch(/^\s*push:/m);
  expect(text).not.toMatch(/^\s*pull_request:/m);
});

test("Dependabot watches GitHub Actions weekly", () => {
  const text = readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8");
  expect(text).toMatch(/package-ecosystem:\s*["']?github-actions["']?/);
  expect(text).toMatch(/interval:\s*["']?weekly["']?/);
});
