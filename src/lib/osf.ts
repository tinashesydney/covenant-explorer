import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ErrorObject } from "ajv";
import osfSchema from "../../data/schema/osf-v1.schema.json";
import type {
  AncientParallel,
  ChainRole,
  IntegrityStatus,
  Location,
  Passage,
  RabbinicVoice,
  RelationshipType,
  Study,
  Topic,
  WordBridge,
} from "../types";
import { sha256Hex } from "./sha256";

export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  lexical_root: "Lexical root",
  canonical_allusion: "Canonical allusion",
  thematic_echo: "Thematic echo",
  exact_quotation: "Exact quotation",
  textual_variant: "Textual variant",
  editorial_interpretation: "Editorial interpretation",
};

const VALID_RELATIONSHIPS = new Set<string>(Object.keys(RELATIONSHIP_LABELS));
const VALID_ROLES = new Set<string>(["hebrew", "septuagint", "new-testament", "aramaic"]);
const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateOsf = ajv.compile(osfSchema);

function asRelationship(raw: unknown): RelationshipType {
  if (typeof raw === "string" && VALID_RELATIONSHIPS.has(raw)) {
    return raw as RelationshipType;
  }
  throw new Error(
    `Unknown relationship type ${JSON.stringify(raw)}. Expected ${[...VALID_RELATIONSHIPS].join(", ")}.`,
  );
}

function asRole(raw: unknown): ChainRole {
  if (typeof raw === "string" && VALID_ROLES.has(raw)) {
    return raw as ChainRole;
  }
  throw new Error(
    `Unknown language role ${JSON.stringify(raw)}. Expected hebrew, septuagint, new-testament, or aramaic.`,
  );
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) sorted[key] = sortValue(source[key]);
    return sorted;
  }
  return value;
}

/**
 * Canonical SHA-256 used by scripture-verify: every key except `content_hash`
 * and `evidence`, sorted recursively, compact JSON, UTF-8.
 */
export function canonicalContentHash(study: Record<string, unknown>): string {
  const canonical: Record<string, unknown> = {};
  for (const key of Object.keys(study).sort()) {
    if (key === "content_hash" || key === "evidence") continue;
    canonical[key] = sortValue(study[key]);
  }
  return `sha256:${sha256Hex(JSON.stringify(canonical))}`;
}

export function integrityOf(study: Record<string, unknown>): IntegrityStatus {
  const actual = study.content_hash;
  if (typeof actual !== "string" || !HASH_PATTERN.test(actual)) return "unverified";
  return canonicalContentHash(study) === actual ? "verified" : "unverified";
}

function readPath(data: unknown, instancePath: string): unknown {
  let current = data;
  for (const part of instancePath.split("/").filter(Boolean)) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function formatOsfError(data: unknown, error: ErrorObject): string {
  const path = error.instancePath || "";
  const missing = (error.params as { missingProperty?: string }).missingProperty;
  if (path.endsWith("/role") && (error.keyword === "enum" || error.keyword === "const")) {
    return `Unknown language role ${JSON.stringify(readPath(data, path))}. Expected hebrew, septuagint, new-testament, or aramaic.`;
  }
  if (path.endsWith("/relationship_type") && error.keyword === "enum") {
    return `Unknown relationship type ${JSON.stringify(readPath(data, path))}. Expected ${[...VALID_RELATIONSHIPS].join(", ")}.`;
  }
  if (path === "/content_hash" && (error.keyword === "pattern" || error.keyword === "type")) {
    return "Malformed content_hash. Expected sha256: followed by 64 lowercase hex characters.";
  }
  if (path === "/osf_version" && (error.keyword === "const" || error.keyword === "enum")) {
    return `Unsupported OSF version ${JSON.stringify(readPath(data, path))}. This app reads OSF v1 (1.0) only.`;
  }
  if (error.keyword === "required" && missing) {
    return `Malformed OSF payload: missing required field ${missing}.`;
  }
  const where = path || "/";
  return `Malformed OSF payload at ${where}: ${error.message ?? "invalid"}.`;
}

function assertValidOsf(data: Record<string, unknown>): void {
  if (validateOsf(data)) return;
  const errors = validateOsf.errors ?? [];
  const message = errors.map((error) => formatOsfError(data, error)).join(" ");
  throw new Error(message || "Malformed OSF payload.");
}

function looksLikeOsf(obj: Record<string, unknown>): boolean {
  return "osf_version" in obj || "word_studies" in obj || "content_hash" in obj || "rabbinic_notes" in obj;
}

export function isOsfV1(data: unknown): data is Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return obj.osf_version === "1.0" && Array.isArray(obj.passages);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function firstList(source: Record<string, unknown>, snake: string, camel: string): string[] {
  if (Array.isArray(source[snake])) return stringList(source[snake]);
  if (Array.isArray(source[camel])) return stringList(source[camel]);
  return [];
}

/**
 * Normalize either a pure OSF v1 JSON document (snake_case) or a legacy Study JSON
 * into Covenant Explorer's Study model. OSF documents are schema-validated and hashed
 * before they are returned.
 */
export function parseStudyPayload(raw: unknown): Study {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Malformed OSF payload: study must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;

  if ("osf_version" in obj && obj.osf_version !== "1.0") {
    throw new Error(
      `Unsupported OSF version ${JSON.stringify(obj.osf_version)}. This app reads OSF v1 (1.0) only.`,
    );
  }

  if (obj.osf_version === "1.0" || looksLikeOsf(obj)) {
    assertValidOsf(obj);
    const study = normalizeOsf(obj);
    study.integrity = integrityOf(obj);
    return study;
  }

  return normalizeLegacy(obj);
}

function normalizeLegacy(obj: Record<string, unknown>): Study {
  const legacy = obj as unknown as Study;
  return {
    ...legacy,
    integrity: integrityOf(obj),
    wordBridges: (legacy.wordBridges || []).map((wb) => ({
      ...wb,
      relationshipType: asRelationship(wb.relationshipType),
      steps: (wb.steps || []).map((step) => ({ ...step, role: asRole(step.role) })),
    })),
  };
}

function normalizeOsf(obj: Record<string, unknown>): Study {
  const rights = (obj.rights && typeof obj.rights === "object" ? obj.rights : {}) as Record<string, unknown>;
  const evidenceRaw = (obj.evidence && typeof obj.evidence === "object" ? obj.evidence : null) as Record<
    string,
    unknown
  > | null;

  const rawPassages = Array.isArray(obj.passages) ? (obj.passages as Record<string, unknown>[]) : [];
  const passages: Passage[] = rawPassages.map((p, idx) => ({
    id: String(p.id ?? `p-${idx + 1}`),
    topicId: String(p.topic_id ?? p.topicId ?? "study-passages"),
    reference: String(p.reference ?? ""),
    book: String(p.book ?? "Scripture"),
    translation: String(p.translation ?? rights.scripture_translation ?? "Public Domain"),
    title: String(p.title ?? p.reference ?? `Passage ${idx + 1}`),
    lead: String(p.lead ?? ""),
    text: String(p.text ?? ""),
    themes: stringList(p.themes),
    locationIds: firstList(p, "location_ids", "locationIds"),
    wordBridgeIds: firstList(p, "word_bridge_ids", "wordBridgeIds"),
    rabbinicIds: firstList(p, "rabbinic_ids", "rabbinicIds"),
    parallelIds: firstList(p, "parallel_ids", "parallelIds"),
  }));

  const rawTopics = Array.isArray(obj.topics) ? (obj.topics as Record<string, unknown>[]) : [];
  let topics: Topic[];
  if (rawTopics.length > 0) {
    topics = rawTopics.map((t, idx) => {
      const id = String(t.id ?? `topic-${idx + 1}`);
      const matched = passages.filter((p) => p.topicId === id);
      return {
        id,
        number: String(t.number ?? String(idx + 1).padStart(2, "0")),
        title: String(t.title ?? `Section ${idx + 1}`),
        summary: String(t.summary ?? ""),
        themes: stringList(t.themes),
        passages: matched,
      };
    });
    const assigned = new Set(topics.flatMap((t) => t.passages.map((p) => p.id)));
    const unassigned = passages.filter((p) => !assigned.has(p.id));
    if (unassigned.length > 0) topics[0].passages.push(...unassigned);
  } else {
    topics = [
      {
        id: "study-passages",
        number: "01",
        title: String(obj.title ?? "Study Passages"),
        summary: String(obj.summary ?? ""),
        themes: [],
        passages,
      },
    ];
  }

  const rawWords = Array.isArray(obj.word_studies)
    ? (obj.word_studies as Record<string, unknown>[])
    : Array.isArray(obj.wordBridges)
      ? (obj.wordBridges as Record<string, unknown>[])
      : [];

  const wordBridges: WordBridge[] = rawWords.map((w, idx) => ({
    id: String(w.id ?? `wb-${idx + 1}`),
    title: String(w.title ?? ""),
    summary: String(w.summary ?? ""),
    relationshipType: asRelationship(w.relationship_type ?? w.relationshipType),
    keywords: stringList(w.keywords),
    passageIds: firstList(w, "passage_ids", "passageIds"),
    steps: Array.isArray(w.steps)
      ? (w.steps as Record<string, unknown>[]).map((s) => ({
          role: asRole(s.role),
          term: String(s.term ?? ""),
          script: String(s.script ?? ""),
          transliteration: String(s.transliteration ?? s.term ?? ""),
          strong: String(s.strong ?? ""),
          gloss: String(s.gloss ?? ""),
          references: stringList(s.references),
        }))
      : [],
  }));

  const rawRabbinic = Array.isArray(obj.rabbinic_notes)
    ? (obj.rabbinic_notes as Record<string, unknown>[])
    : Array.isArray(obj.rabbinicVoices)
      ? (obj.rabbinicVoices as Record<string, unknown>[])
      : [];

  const rabbinicVoices: RabbinicVoice[] = rawRabbinic.map((r, idx) => ({
    id: String(r.id ?? `rv-${idx + 1}`),
    heading: String(r.heading ?? r.citation ?? ""),
    citation: String(r.citation ?? ""),
    work: String(r.work ?? ""),
    edition: String(r.edition ?? ""),
    summary: String(r.summary ?? ""),
    sefariaUrl: String(r.sefaria_url ?? r.sefariaUrl ?? ""),
    links: Array.isArray(r.links)
      ? (r.links as Record<string, unknown>[]).map((l) => ({
          label: String(l.label ?? "Source"),
          url: String(l.url ?? ""),
        }))
      : [],
    passageIds: firstList(r, "passage_ids", "passageIds"),
    topicIds: firstList(r, "topic_ids", "topicIds"),
  }));

  const rawParallels = Array.isArray(obj.ancient_parallels)
    ? (obj.ancient_parallels as Record<string, unknown>[])
    : Array.isArray(obj.ancientParallels)
      ? (obj.ancientParallels as Record<string, unknown>[])
      : [];

  const ancientParallels: AncientParallel[] = rawParallels.map((ap, idx) => ({
    id: String(ap.id ?? `ap-${idx + 1}`),
    title: String(ap.title ?? ""),
    citation: String(ap.citation ?? ""),
    tradition: String(ap.tradition ?? ""),
    dateLabel: String(ap.date_label ?? ap.dateLabel ?? ""),
    summary: String(ap.summary ?? ""),
    explanation: String(ap.explanation ?? ""),
    sourceUrl: String(ap.source_url ?? ap.sourceUrl ?? ""),
    passageIds: firstList(ap, "passage_ids", "passageIds"),
    locationIds: firstList(ap, "location_ids", "locationIds"),
  }));

  const rawLocations = Array.isArray(obj.locations) ? (obj.locations as Record<string, unknown>[]) : [];
  const locations: Location[] = rawLocations.map((loc, idx) => ({
    id: String(loc.id ?? `loc-${idx + 1}`),
    ancientName: String(loc.ancient_name ?? loc.ancientName ?? ""),
    modernName: String(loc.modern_name ?? loc.modernName ?? ""),
    country: String(loc.country ?? ""),
    latitude: typeof loc.latitude === "number" ? loc.latitude : null,
    longitude: typeof loc.longitude === "number" ? loc.longitude : null,
    pinned: Boolean(loc.pinned ?? (typeof loc.latitude === "number" && typeof loc.longitude === "number")),
    identification: String(loc.identification ?? "Identified"),
    role: String(loc.role ?? ""),
    passageIds: firstList(loc, "passage_ids", "passageIds"),
  }));

  const passageMap = new Map(passages.map((p) => [p.id, p]));
  for (const wb of wordBridges) {
    for (const pid of wb.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.wordBridgeIds.includes(wb.id)) p.wordBridgeIds.push(wb.id);
    }
  }
  for (const rv of rabbinicVoices) {
    for (const pid of rv.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.rabbinicIds.includes(rv.id)) p.rabbinicIds.push(rv.id);
    }
  }
  for (const ap of ancientParallels) {
    for (const pid of ap.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.parallelIds.includes(ap.id)) p.parallelIds.push(ap.id);
    }
  }
  for (const loc of locations) {
    for (const pid of loc.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.locationIds.includes(loc.id)) p.locationIds.push(loc.id);
    }
  }

  const verifier = typeof evidenceRaw?.verifier === "string" ? evidenceRaw.verifier : "";
  const verifierVersion =
    typeof evidenceRaw?.verifier_version === "string"
      ? evidenceRaw.verifier_version
      : typeof evidenceRaw?.verifierVersion === "string"
        ? evidenceRaw.verifierVersion
        : "";

  return {
    id: String(obj.id ?? "custom-study"),
    osfVersion: String(obj.osf_version ?? "1.0"),
    contentHash: typeof obj.content_hash === "string" ? obj.content_hash : undefined,
    evidence: evidenceRaw
      ? {
          verifier,
          verifierVersion,
          verifiedAt: typeof evidenceRaw.verified_at === "string" ? evidenceRaw.verified_at : undefined,
          dimensions:
            evidenceRaw.dimensions && typeof evidenceRaw.dimensions === "object"
              ? (evidenceRaw.dimensions as Record<string, string>)
              : {},
        }
      : undefined,
    title: String(obj.title ?? "Untitled OSF Study"),
    series: String(obj.series ?? "Open Study Format"),
    studyNumber: Number(obj.study_number ?? obj.studyNumber ?? 1),
    edition: String(obj.edition ?? "OSF v1"),
    subtitle: String(obj.subtitle ?? obj.summary ?? ""),
    language: String(obj.language ?? "en"),
    scriptureTranslation: String(rights.scripture_translation ?? obj.scriptureTranslation ?? "Public Domain"),
    copyrightNotice: String(rights.copyright_notice ?? obj.copyrightNotice ?? ""),
    provenance: String(rights.provenance ?? obj.provenance ?? "Loaded as Open Study Format (OSF v1) JSON."),
    summary: String(obj.summary ?? ""),
    topics,
    wordBridges,
    rabbinicVoices,
    ancientParallels,
    locations,
    bibliography: stringList(obj.bibliography),
  };
}

/**
 * Rewrite github.com/<owner>/<repo>/blob/<ref>/<path> to the raw file URL.
 * Other URLs are returned unchanged.
 */
export function rewriteGitHubBlobUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") return rawUrl;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 5 || parts[2] !== "blob") return rawUrl;
  const [owner, repo, , ref, ...rest] = parts;
  const path = rest.map((segment) => encodeURIComponent(segment)).join("/");
  return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${path}`;
}

/**
 * Validate external ?study= URLs strictly: HTTPS only, no private/loopback/metadata hosts.
 */
export function validateStudyUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid study URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("External study URLs must use https://.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    /^10./.test(host) ||
    /^192.168./.test(host) ||
    /^169.254./.test(host) ||
    /^172.(1[6-9]|2d|3[0-1])./.test(host)
  ) {
    throw new Error("Private or loopback study URLs are not permitted.");
  }
  return parsed;
}

const MAX_REMOTE_BYTES = 5_000_000;

export async function fetchStudyFromUrl(rawUrl: string, signal?: AbortSignal): Promise<Study> {
  const url = validateStudyUrl(rewriteGitHubBlobUrl(rawUrl));
  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Could not load study (${response.status} ${response.statusText}).`);
  }
  const text = await response.text();
  if (text.length > MAX_REMOTE_BYTES) {
    throw new Error("Remote OSF study exceeds the 5 MB safety limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Malformed OSF payload: the response is not JSON.");
  }
  return parseStudyPayload(parsed);
}

export function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException || err instanceof Error) && err.name === "AbortError";
}
