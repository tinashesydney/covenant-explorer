import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

test("study files match the OSF v1 schema and cross-links", () => {
  const output = execFileSync(process.execPath, ["scripts/validate-data.mjs"], {
    encoding: "utf8",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
  });
  expect(output).toMatch(/Validated 5 study files/);
});
