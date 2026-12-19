import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const copy = readFileSync(new URL("../src/copy.ts", import.meta.url), "utf8");

test("interface copy uses Australian spelling and spaced en dashes", () => {
  expect(copy).toMatch(/Colour/);
  expect(copy).toMatch(/honour/);
  expect(copy).toContain(" – ");
  expect(copy).not.toMatch(/\bhonor\b/);
  expect(copy).not.toMatch(/\bfavor\b/);
  expect(copy).not.toMatch(/\bcolor\b/);
});

test("subtitle names the biblical and Second Temple workspace", () => {
  expect(copy).toContain('appSubtitle: "Open Biblical & Second Temple Workspace"');
});
