import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const phrase = "Open Biblical & Second Temple Workspace";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const header = readFileSync(new URL("../src/components/Header.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("title, header, and readme brand the biblical workspace", () => {
  expect(html).toContain(`<title>Covenant Explorer – ${phrase}</title>`);
  expect(html).toContain(`name="description"`);
  expect(html).toContain(phrase);
  expect(html).toMatch(/Kaspa/);
  expect(header).toContain("copy.appSubtitle");
  expect(app).toContain("copy.appSubtitle");
  expect(app).toContain(" – ");
  expect(readme).toContain(phrase);
  expect(readme).toMatch(/Kaspa/);
  expect(pkg.version).toBe("2.2.0");
  expect(pkg.description).toContain(phrase);
});
