import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

const root = resolve(new URL("..", import.meta.url).pathname);
const legacySchema = JSON.parse(readFileSync(join(root, "data/schema/study.schema.json"), "utf8"));
const osfSchema = JSON.parse(readFileSync(join(root, "data/schema/osf-v1.schema.json"), "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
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
  if (file.startsWith(studiesDir) && data.osf_version !== "1.0") {
    errors.push(`${file}: bundled studies must be OSF v1. Legacy JSON is not a canonical study.`);
  } else if (data.osf_version === "1.0") {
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

const manifest = JSON.parse(readFileSync(join(root, "data/study-manifest.json"), "utf8"));
const studyFiles = readdirSync(studiesDir).filter((name) => name.endsWith(".json"));
const manifestFiles = new Set(manifest.map((entry) => entry.file));
for (const file of studyFiles) {
  if (!manifestFiles.has(file)) errors.push(`data/study-manifest.json is missing ${file}`);
}
for (const entry of manifest) {
  const file = join(studiesDir, entry.file);
  if (!studyFiles.includes(entry.file)) {
    errors.push(`data/study-manifest.json lists missing file ${entry.file}`);
    continue;
  }
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (data.id !== entry.id) errors.push(`${entry.file}: manifest id ${entry.id} does not match ${data.id}`);
  const number = data.study_number ?? data.studyNumber;
  if (number !== entry.studyNumber) errors.push(`${entry.file}: manifest studyNumber does not match`);
  if (data.title !== entry.title) errors.push(`${entry.file}: manifest title does not match`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Validated ${files.length} study files (OSF v1 + examples).`);
