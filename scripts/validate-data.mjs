import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = resolve(new URL("..", import.meta.url).pathname);
const legacySchema = JSON.parse(readFileSync(join(root, "data/schema/study.schema.json"), "utf8"));
const osfSchema = JSON.parse(readFileSync(join(root, "data/schema/osf-v1.schema.json"), "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateLegacy = ajv.compile(legacySchema);
const validateOsf = ajv.compile(osfSchema);

const studiesDir = join(root, "data/studies");
const examplesDir = join(root, "data/examples");

const files = [
  ...readdirSync(studiesDir).filter((f) => f.endsWith(".json")).map((f) => join(studiesDir, f)),
  ...readdirSync(examplesDir).filter((f) => f.endsWith(".json")).map((f) => join(examplesDir, f)),
];

const errors = [];
for (const file of files) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (data.osf_version === "1.0") {
    if (!validateOsf(data)) {
      for (const err of validateOsf.errors || []) {
        errors.push(`${file}: OSF ${err.instancePath || "/"} ${err.message}`);
      }
    }
  } else {
    if (!validateLegacy(data)) {
      for (const err of validateLegacy.errors || []) {
        errors.push(`${file}: ${err.instancePath || "/"} ${err.message}`);
      }
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Validated ${files.length} study files (OSF v1 + examples).`);
