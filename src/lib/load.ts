import manifest from "../../data/study-manifest.json";
import type { Study } from "../types";
import { loadStudy, readResponseTextCapped } from "./osf";

export interface StudyManifestEntry {
  id: string;
  title: string;
  studyNumber: number;
  file: string;
}

const studyUrls = import.meta.glob("../../data/studies/*.json", {
  query: "?url",
  import: "default",
  eager: true,
}) as Record<string, string>;

export function studyCatalog(): StudyManifestEntry[] {
  return [...manifest].sort((a, b) => a.studyNumber - b.studyNumber || a.title.localeCompare(b.title));
}

export function bundledStudyUrl(file: string): string {
  const entry = Object.entries(studyUrls).find(([key]) => key.endsWith(`/${file}`));
  if (!entry) throw new Error(`Missing bundled study ${file}.`);
  return entry[1];
}

/** Fetch one built-in study. The JSON stays out of the entry chunk. */
export async function loadBundledStudy(id: string, signal?: AbortSignal): Promise<Study> {
  const item = studyCatalog().find((entry) => entry.id === id);
  if (!item) throw new Error(`Unknown built-in study ${id}.`);
  const response = await fetch(bundledStudyUrl(item.file), {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Could not load ${item.title} (${response.status}).`);
  const text = await readResponseTextCapped(response, signal);
  const result = await loadStudy(text, "builtin");
  if (!result.ok) throw new Error(result.banner);
  return result.study;
}
