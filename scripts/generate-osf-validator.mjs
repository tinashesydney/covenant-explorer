import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = path.join(root, "data/schema/osf-v1.schema.json");
const outputPath = path.join(root, "src/lib/generated/osf-validator.js");

/**
 * Ajv's standalone emitter references `ucs2length` through a CommonJS runtime
 * module (`exports.default = fn`). Vite/Rolldown then binds that default to
 * `{ default: fn }`, so the first `minLength` check throws
 * "is not a function" in the browser bundle. Inline the same code-point
 * counter as pure ESM and leave no `ajv/dist/runtime` import behind.
 */
const UCS2LENGTH_ESM = `function ucs2length(str) {
  const len = str.length;
  let length = 0;
  let pos = 0;
  let value;
  while (pos < len) {
    length++;
    value = str.charCodeAt(pos++);
    if (value >= 0xd800 && value <= 0xdbff && pos < len) {
      value = str.charCodeAt(pos);
      if ((value & 0xfc00) === 0xdc00) pos++;
    }
  }
  return length;
}`;

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  code: { source: true, esm: true },
});
const validate = ajv.compile(schema);
let source = standaloneCode(ajv, validate);

const rewrites = [
  [
    /import\s+ucs2length\s+from\s+["']ajv\/dist\/runtime\/ucs2length(?:\.js)?["'];?/,
    UCS2LENGTH_ESM,
  ],
  [
    /const\s+(func\d+)\s*=\s*require\(["']ajv\/dist\/runtime\/ucs2length["']\)\.default;?/,
    `${UCS2LENGTH_ESM}\nconst $1 = ucs2length;`,
  ],
];

let rewritten = false;
for (const [pattern, replacement] of rewrites) {
  if (pattern.test(source)) {
    source = source.replace(pattern, replacement);
    rewritten = true;
  }
}

if (!rewritten || !source.includes("function ucs2length(")) {
  throw new Error("Standalone OSF validator did not receive an inlined ESM ucs2length helper.");
}

const runtimeImport = source.match(/ajv\/dist\/runtime\/[A-Za-z0-9._-]*/);
if (runtimeImport) {
  throw new Error(
    `Standalone OSF validator still imports Ajv runtime ${runtimeImport[0]}. Inline it; do not default-import CommonJS.`,
  );
}
if (source.includes("require(")) {
  throw new Error("Standalone OSF validator still contains a CommonJS require().");
}

mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, source);
console.log(`Wrote ${path.relative(root, outputPath)}`);
