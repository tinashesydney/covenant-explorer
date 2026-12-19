import type { Study } from "../types";
import { parseStudyPayload } from "./osf";

const modules = import.meta.glob("../../data/studies/*.json", { eager: true });

export function loadStudies(): Study[] {
  return Object.values(modules)
    .map((mod) => parseStudyPayload((mod as { default: unknown }).default))
    .sort((a, b) => a.studyNumber - b.studyNumber || a.title.localeCompare(b.title));
}
