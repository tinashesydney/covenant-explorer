import { readdirSync, readFileSync } from "node:fs";
import { parseStudyPayload } from "../src/lib/osf";
import type { Study } from "../src/types";

export function readBundledStudies(): Study[] {
  const dir = new URL("../data/studies/", import.meta.url);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => parseStudyPayload(JSON.parse(readFileSync(new URL(name, dir), "utf8"))))
    .sort((a, b) => a.studyNumber - b.studyNumber || a.title.localeCompare(b.title));
}
