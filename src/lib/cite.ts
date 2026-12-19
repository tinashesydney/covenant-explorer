import type { Study } from "../types";

function citeId(study: Study): string {
  return (study.originalId || study.id).replace(/[^A-Za-z0-9_-]+/g, "-");
}

function hashNote(study: Study): string {
  return study.contentHash ? `content_hash: ${study.contentHash}` : "content_hash: not stated";
}

function bibtexEscape(value: string): string {
  return value.replace(/[\\{}]/g, (char) => `\\${char}`);
}

export function citeCsl(study: Study, url: string): string {
  const entry = {
    id: citeId(study),
    type: "document",
    title: study.title,
    publisher: "Covenant Explorer",
    language: study.language || undefined,
    URL: url,
    note: hashNote(study),
  };
  return JSON.stringify([entry], null, 2);
}

export function citeBibtex(study: Study, url: string): string {
  const fields = [
    `  title = {${bibtexEscape(study.title)}}`,
    `  howpublished = {Covenant Explorer}`,
    `  note = {${bibtexEscape(hashNote(study))}}`,
    `  url = {${bibtexEscape(url)}}`,
  ];
  if (study.language) fields.push(`  language = {${bibtexEscape(study.language)}}`);
  return `@misc{${citeId(study)},\n${fields.join(",\n")}\n}`;
}

export function citeMarkdown(study: Study, url: string): string {
  const hash = study.contentHash ? `\`${study.contentHash}\`` : "not stated";
  return `*${study.title}*. Covenant Explorer. content_hash: ${hash}. ${url}`;
}

/** Share link: study URL, passage hash, and a sha256 pin for remote studies. */
export function shareableStudyUrl(currentHref: string, study: Study, hash: string): string {
  const url = new URL(currentHref);
  if (study.origin === "remote" && study.sourceUrl) {
    url.searchParams.set("study", study.sourceUrl);
    if (study.contentHash) url.searchParams.set("sha256", study.contentHash.replace(/^sha256:/, ""));
  } else {
    url.searchParams.delete("study");
    url.searchParams.delete("sha256");
  }
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  url.hash = fragment;
  return url.toString();
}

export function downloadName(study: Study): string {
  const base = citeId(study).replace(/^-+|-+$/g, "") || "study";
  return `${base}.osf.json`;
}
