import { copy } from "../copy";
import type { Study } from "../types";

function citeId(study: Study): string {
  return (study.originalId || study.id).replace(/[^A-Za-z0-9_-]+/g, "-");
}

function hashNote(study: Study): string {
  return study.contentHash ? `content_hash: ${study.contentHash}` : "content_hash: not stated";
}

function bibtexEscape(value: string): string {
  return value.replace(/[\\{}&%$#_~^]/g, (char) => `\\${char}`);
}

function markdownEscape(value: string): string {
  return value.replace(/[\\`*_{}[\]()#&%+\-.!|]/g, (char) => `\\${char}`);
}

/** http(s) URLs only. Local files and other schemes are omitted from citations. */
export function resolvableHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function citeCsl(study: Study, url: string | null): string {
  const entry: Record<string, unknown> = {
    id: citeId(study),
    type: "document",
    title: study.title,
    publisher: "Covenant Explorer",
    language: study.language || undefined,
    note: hashNote(study),
  };
  const link = resolvableHttpUrl(url);
  if (link) entry.URL = link;
  return JSON.stringify([entry], null, 2);
}

export function citeBibtex(study: Study, url: string | null): string {
  const fields = [
    `  title = {${bibtexEscape(study.title)}}`,
    `  howpublished = {Covenant Explorer}`,
    `  note = {${bibtexEscape(hashNote(study))}}`,
  ];
  const link = resolvableHttpUrl(url);
  if (link) fields.push(`  url = {${bibtexEscape(link)}}`);
  if (study.language) fields.push(`  language = {${bibtexEscape(study.language)}}`);
  return `@misc{${citeId(study)},\n${fields.join(",\n")}\n}`;
}

export function citeMarkdown(study: Study, url: string | null): string {
  const hash = study.contentHash ? `\`${study.contentHash.replace(/`/g, "")}\`` : "not stated";
  const link = resolvableHttpUrl(url);
  const tail = link ? ` ${link}` : "";
  return `*${markdownEscape(study.title)}*. Covenant Explorer. content_hash: ${hash}.${tail}`;
}

/**
 * Why a share link must not be generated. Null means the link can be opened again.
 * An unverified hash is refused: the reloaded pin would reject the study.
 */
export function shareBlockReason(study: Study): string | null {
  if (study.integrity === "unverified") {
    return study.contentHash ? copy.unverifiedShareNote : copy.missingHashShareNote;
  }
  if (study.embedded && !study.osfGz) return copy.missingEmbeddedShareNote;
  if (study.origin === "local" && !study.embedded) return copy.localShareNote;
  if (study.origin === "remote" && !study.sourceUrl) return copy.missingSourceShareNote;
  return null;
}

function applyStudyQuery(url: URL, study: Study): void {
  url.searchParams.delete("study");
  url.searchParams.delete("sha256");
  if (study.origin !== "remote" || !study.sourceUrl) return;
  let source: URL;
  try {
    source = new URL(study.sourceUrl);
  } catch {
    return;
  }
  if (source.protocol !== "https:") return;
  url.searchParams.set("study", study.sourceUrl);
  if (study.contentHash) url.searchParams.set("sha256", study.contentHash.replace(/^sha256:/, ""));
}

function fragmentForStudy(study: Study, hash: string): string {
  let fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!study.embedded || !study.osfGz) return fragment;
  const params = new URLSearchParams(fragment);
  params.delete("study");
  params.set("osf-gz", study.osfGz);
  return params.toString();
}

/** Address-bar path, query, and hash for the open study. Local files still update the view. */
export function explorerAddress(currentHref: string, study: Study, hash: string): string | null {
  let url: URL;
  try {
    url = new URL(currentHref);
  } catch {
    return null;
  }
  applyStudyQuery(url, study);
  const fragment = fragmentForStudy(study, hash);
  url.hash = fragment;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Share link for a study that can be opened again from a URL.
 * Local files return null: the OSF file itself is what should be shared.
 * Unverified, inconsistent, or mismatched hashes return null as well.
 */
export function shareableStudyUrl(currentHref: string, study: Study, hash: string): string | null {
  if (shareBlockReason(study)) return null;
  if (study.origin === "local" && !study.embedded) return null;
  let url: URL;
  try {
    url = new URL(currentHref);
  } catch {
    return null;
  }
  applyStudyQuery(url, study);
  const fragment = fragmentForStudy(study, hash);
  url.hash = fragment;
  return resolvableHttpUrl(url.toString());
}

export function downloadName(study: Study): string {
  const raw = study.originalId || study.id || "study";
  const stem = raw
    .replace(/\.osf\.json$/i, "")
    .replace(/\.json$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.\-_]+|[.\-_]+$/g, "")
    .slice(0, 80);
  return `${stem || "study"}.osf.json`;
}
