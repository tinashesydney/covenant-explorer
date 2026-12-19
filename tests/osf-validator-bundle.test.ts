import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { build } from "vite";

const root = new URL("..", import.meta.url);
const generatedUrl = new URL("../src/lib/generated/osf-validator.js", import.meta.url);

type ValidateFn = ((data: unknown) => boolean) & {
  errors?: Array<{ instancePath?: string; keyword?: string }> | null;
};

function ucs2FromSource(source: string): (value: string) => number {
  const match = source.match(/function ucs2length\(str\) \{[\s\S]*?\n\}/);
  expect(match, "generated validator should inline ucs2length").toBeTruthy();
  return new Function(`${match?.[0]}\nreturn ucs2length;`)() as (value: string) => number;
}

test("the generated validator inlines ucs2length and does not import Ajv runtime", async () => {
  const source = await readFile(generatedUrl, "utf8");
  expect(source).toContain("function ucs2length(str)");
  expect(source).not.toMatch(/ajv\/dist\/runtime/);
  expect(source).not.toContain("require(");
  expect(source).not.toMatch(/from\s+["']ajv\//);

  const ucs2length = ucs2FromSource(source);
  expect(ucs2length("")).toBe(0);
  expect(ucs2length("abc")).toBe(3);
  expect(ucs2length("é")).toBe(1);
  expect(ucs2length("😀")).toBe(1);
  expect(ucs2length("a😀b")).toBe(3);
  expect(ucs2length("\uD800\uDC00")).toBe(1);
  expect(ucs2length("\uD800")).toBe(1);
  expect(ucs2length("\uDC00")).toBe(1);
  expect(ucs2length("\uD800\uDC00\uD800")).toBe(2);

  const validate = (await import(generatedUrl.href)).default as ValidateFn;
  const minimal = JSON.parse(await readFile(new URL("../data/examples/minimal.osf.json", import.meta.url), "utf8"));
  expect(validate(minimal)).toBe(true);

  const topicless = { ...minimal, id: "topicless-john", topics: [] };
  expect(validate(topicless)).toBe(true);

  const emojiLanguage = { ...minimal, language: "😀" };
  expect(validate(emojiLanguage)).toBe(false);
  expect(validate.errors?.some((error) => error.instancePath === "/language" && error.keyword === "minLength")).toBe(true);
});

test("a minified Vite bundle validates OSF files without the ucs2length interop crash", async () => {
  const outDir = await mkdtemp(path.join(tmpdir(), "osf-validate-"));
  try {
    await build({
      logLevel: "error",
      configFile: false,
      build: {
        outDir,
        emptyOutDir: true,
        minify: true,
        lib: {
          entry: path.join(fileURLToPath(root), "src/lib/generated/osf-validator.js"),
          formats: ["es"],
          fileName: "osf-validate",
        },
      },
    });
    const bundledName = (await readdir(outDir)).find((name) => name.endsWith(".js"));
    expect(bundledName).toBeTruthy();
    const bundledPath = path.join(outDir, bundledName ?? "");
    const bundled = await readFile(bundledPath, "utf8");
    expect(bundled).not.toContain("ajv/dist/runtime");
    expect(bundled).not.toMatch(/require\(["']ajv\/dist\/runtime/);
    expect(bundled.includes("55296") || bundled.includes("0xd800")).toBe(true);

    const loaded = await import(pathToFileURL(bundledPath).href);
    const validate = loaded.default as ValidateFn;
    expect(typeof validate).toBe("function");

    const minimal = JSON.parse(await readFile(new URL("../data/examples/minimal.osf.json", import.meta.url), "utf8"));
    expect(() => validate(minimal)).not.toThrow();
    expect(validate(minimal)).toBe(true);

    const topicless = { ...minimal, id: "topicless-john", topics: [] as unknown[] };
    expect(validate(topicless)).toBe(true);

    const emojiLanguage = { ...minimal, language: "😀" };
    expect(validate(emojiLanguage)).toBe(false);
    expect(validate.errors?.some((error) => error.instancePath === "/language" && error.keyword === "minLength")).toBe(true);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

