import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
const html = readFileSync(join(dist, "index.html"), "utf8");
const entryHref = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
if (!entryHref) {
  console.error("Could not find the entry script in dist/index.html");
  process.exit(1);
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) walk(path, files);
    else if (name.name.endsWith(".js")) files.push(path);
  }
  return files;
}

const files = walk(dist);
const entryName = entryHref.split("/").pop();
const entryPath = files.find((file) => file.endsWith(`/${entryName}`) || file.endsWith(`\\${entryName}`));
if (!entryPath) {
  console.error(`Entry script ${entryHref} was not found under dist/`);
  process.exit(1);
}

const ENTRY_LIMIT = 300 * 1024;
const CHUNK_LIMIT = 500 * 1024;
let failed = false;
let sawUcs2 = false;

for (const file of files) {
  if (readFileSync(file, "utf8").includes("ajv/dist/runtime")) {
    console.error(`${file} still imports ajv/dist/runtime.`);
    failed = true;
  }
}

for (const file of files) {
  const size = statSync(file).size;
  const isEntry = file === entryPath;
  const limit = isEntry ? ENTRY_LIMIT : CHUNK_LIMIT;
  const kind = isEntry ? "entry" : "chunk";
  const kb = (size / 1024).toFixed(1);
  console.log(`${kind} ${file} ${kb} kB`);
  if (size > limit) {
    console.error(`${file} is ${kb} kB, over the ${limit / 1024} kB ${kind} budget.`);
    failed = true;
  }
  const text = readFileSync(file, "utf8");
  if (text.includes("ajv/dist/runtime") || /require\(["']ajv\/dist\/runtime/.test(text)) {
    console.error(`${file} still imports an Ajv CommonJS runtime helper.`);
    failed = true;
  }
  if ((text.includes("55296") && text.includes("64512")) || text.includes("0xd800")) sawUcs2 = true;
}

if (!sawUcs2) {
  console.error("Production bundle is missing the inlined ucs2length helper.");
  failed = true;
}

if (failed) process.exit(1);
console.log("Bundle size budget passed.");
