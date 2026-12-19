import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = path.join(root, "data/schema/osf-v1.schema.json");
const outputPath = path.join(root, "src/lib/generated/osf-validator.js");

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  code: { source: true, esm: true },
});
const validate = ajv.compile(schema);
let source = standaloneCode(ajv, validate);

// Ajv inlines ucs2length with a CommonJS require even when esm: true.
// Rewrite that helper to an ESM import so the browser bundle can load it.
source = source.replace(
  /const (func\d+) = require\("ajv\/dist\/runtime\/ucs2length"\)\.default;/,
  'import ucs2length from "ajv/dist/runtime/ucs2length.js";\nconst $1 = ucs2length;',
);
if (source.includes("require(")) {
  throw new Error("Standalone OSF validator still contains a CommonJS require().");
}

mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, source);
console.log(`Wrote ${path.relative(root, outputPath)}`);
