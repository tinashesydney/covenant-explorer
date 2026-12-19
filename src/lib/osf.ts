import type {
  AncientParallel,
  ChainRole,
  IntegrityStatus,
  Location,
  Passage,
  RabbinicVoice,
  RelationshipType,
  Study,
  StudyOrigin,
  Topic,
  WordBridge,
} from "../types";
import { indexToLineColumn, locatePointer, locatePointers } from "./json-location";
import type { SchemaFailure } from "./osf-validate";
import { MAX_STUDY_BYTES, StudySizeError } from "./osf-limits";
import { evidenceTone } from "./evidence";
import {
  duplicateKeyFindings,
  integerFindings,
  jsonContainerDepth,
  lintOsfSemantics,
  MAX_JSON_DEPTH,
  stripLeadingUtf8Bom,
  type RawFinding,
} from "./osf-semantics";
import { sha256Hex } from "./sha256";

export { MAX_JSON_DEPTH, MAX_STUDY_BYTES, StudySizeError };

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
/** Schema allows a bare 64-hex digest or the `sha256:` form. Writers still emit the prefix. */
const HASH_PATTERN = /^(?:sha256:)?[0-9a-f]{64}$/;
export const VALIDATION_ROW_CAP = 50;
export const STUDY_FETCH_TIMEOUT_MS = 15_000;

const STUDY_MEDIA_TYPES = new Set(["", "application/json", "text/json", "text/plain", "application/octet-stream"]);

const studySources = new Map<string, string>();

export function rememberStudySource(id: string, text: string): void {
  studySources.set(id, text);
}

export function rememberedStudySource(id: string): string | undefined {
  return studySources.get(id);
}

export interface StudyIssue {
  pointer: string;
  message: string;
  line: number | null;
  column: number | null;
  expected: string | null;
  code?: string;
  severity?: "error" | "warning";
  snippet?: string;
}

export type LoadStudyResult =
  | { ok: true; study: Study; warnings: StudyIssue[]; totalWarnings: number }
  | { ok: false; banner: string; totalIssues: number; issues: StudyIssue[] };

function failed(banner: string, issues: StudyIssue[], totalIssues = issues.length): LoadStudyResult {
  return { ok: false, banner, totalIssues, issues };
}

export interface LoadStudyOptions {
  sourceUrl?: string;
  pin?: string | null;
  /** The bytes live in `#osf-gz=`, so a verified study can be shared again. */
  embedded?: boolean;
  /** Gzip base64url payload that reopens this embedded study. */
  osfGz?: string;
}

/** Hex body of a content hash. Accepts `sha256:` or a bare digest. Does not rewrite the original. */
export function contentHashHex(value: string): string | null {
  const match = /^(?:sha256:)?([0-9a-f]{64})$/.exec(value.trim());
  return match?.[1] ?? null;
}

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

function compareUtf16(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function serializeNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new TypeError("JSON canonicalization rejects non-finite numbers.");
  }
  // Integer tokens outside ±(2^53-1) are rejected from the OSF text before this runs.
  // Exponents such as 1e+16 stay finite JSON numbers and use ECMAScript formatting.
  return JSON.stringify(value === 0 ? 0 : value);
}

function serializeString(value: string): string {
  if (hasLoneSurrogate(value)) {
    throw new TypeError("JSON canonicalization rejects lone surrogates.");
  }
  return JSON.stringify(value);
}

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS).
 * Object keys are ordered by UTF-16 code units. Numbers use ECMAScript formatting.
 * Non-finite numbers and lone surrogates are rejected.
 */
export function canonicalize(value: unknown): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "boolean") return value ? "true" : "false";
  if (kind === "number") return serializeNumber(value as number);
  if (kind === "string") return serializeString(value as string);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  if (kind === "object") {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source).sort(compareUtf16);
    const members = keys.map((key) => `${serializeString(key)}:${canonicalize(source[key])}`);
    return `{${members.join(",")}}`;
  }
  throw new TypeError(`Cannot canonicalize ${kind}.`);
}

/**
 * SHA-256 of the RFC 8785 form of the study, excluding `content_hash` and `evidence`
 * so the digest matches scripture-verify and the hashes stored on bundled studies.
 */
type LegacyNode =
  | null
  | boolean
  | string
  | { num: string }
  | LegacyNode[]
  | { obj: Array<[string, LegacyNode]> };

function legacyFromText(text: string): string {
  let i = 0;
  const skip = () => {
    while (i < text.length && " \t\r\n".includes(text[i])) i += 1;
  };
  const readString = (): string => {
    i += 1;
    let value = "";
    while (i < text.length) {
      const char = text[i];
      if (char === '"') {
        i += 1;
        return value;
      }
      if (char === "\\") {
        const next = text[i + 1];
        const named: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (next === "u") {
          value += String.fromCharCode(Number.parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
          continue;
        }
        value += named[next] ?? next ?? "";
        i += 2;
        continue;
      }
      value += char;
      i += 1;
    }
    return value;
  };
  const parse = (): LegacyNode => {
    skip();
    const char = text[i];
    if (char === "{") return parseObject();
    if (char === "[") return parseArray();
    if (char === '"') return readString();
    if (text.startsWith("true", i)) {
      i += 4;
      return true;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return false;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return null;
    }
    const start = i;
    if (text[i] === "-") i += 1;
    while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    if (text[i] === ".") {
      i += 1;
      while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    if (text[i] === "e" || text[i] === "E") {
      i += 1;
      if (text[i] === "+" || text[i] === "-") i += 1;
      while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    return { num: text.slice(start, i) };
  };
  const parseObject = (): LegacyNode => {
    i += 1;
    const obj: Array<[string, LegacyNode]> = [];
    skip();
    if (text[i] === "}") {
      i += 1;
      return { obj };
    }
    while (i < text.length) {
      skip();
      const key = readString();
      skip();
      if (text[i] === ":") i += 1;
      obj.push([key, parse()]);
      skip();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "}") {
        i += 1;
        break;
      }
      break;
    }
    return { obj };
  };
  const parseArray = (): LegacyNode => {
    i += 1;
    const items: LegacyNode[] = [];
    skip();
    if (text[i] === "]") {
      i += 1;
      return items;
    }
    while (i < text.length) {
      items.push(parse());
      skip();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "]") {
        i += 1;
        break;
      }
      break;
    }
    return items;
  };
  const emit = (node: LegacyNode): string => {
    if (node === null) return "null";
    if (typeof node === "boolean") return node ? "true" : "false";
    if (typeof node === "string") return JSON.stringify(node);
    if (Array.isArray(node)) return `[${node.map((item) => emit(item)).join(",")}]`;
    if ("num" in node) return node.num;
    const entries = [...node.obj].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return `{${entries.map(([key, value]) => `${JSON.stringify(key)}:${emit(value)}`).join(",")}}`;
  };
  const root = parse();
  if (root && typeof root === "object" && "obj" in root) {
    root.obj = root.obj.filter(([key]) => key !== "content_hash" && key !== "evidence");
  }
  return emit(root);
}

export type ContentHashStatus = "match" | "mismatch" | "legacy" | "unhashable" | "absent";

/** Hash agreement with scripture-verify. A non-portable integer cannot be hashed. */
export function contentHashStatus(text: string, study: Record<string, unknown>): ContentHashStatus {
  // A bare integer past 2^53-1 cannot be hashed. Exponent spellings such as 1e16
  // still have an RFC 8785 form, which scripture-verify records separately from SV605.
  if (integerFindings(text).some((item) => /integer -?\d+ is outside/.test(item.message))) return "unhashable";
  let digest: string;
  try {
    digest = canonicalContentHash(study);
  } catch {
    return "unhashable";
  }
  const actual = study.content_hash;
  if (typeof actual !== "string") return "absent";
  const actualHex = contentHashHex(actual);
  const digestHex = contentHashHex(digest);
  if (actualHex && digestHex && actualHex === digestHex) return "match";
  try {
    const legacy = sha256Hex(legacyFromText(text));
    if (actualHex === legacy) return "legacy";
  } catch {
    return "unhashable";
  }
  return "mismatch";
}

export function canonicalContentHash(study: Record<string, unknown>): string {
  const canonical = Object.fromEntries(
    Object.entries(study).filter(([key]) => key !== "content_hash" && key !== "evidence"),
  );
  return `sha256:${sha256Hex(canonicalize(canonical))}`;
}

export function integrityIssue(study: Study): StudyIssue | null {
  if (study.integrity !== "unverified") return null;
  if (study.contentHash) {
    return {
      pointer: "/content_hash",
      code: "SV602",
      severity: "error",
      message: "OSF content_hash does not match the canonical study.",
      line: null,
      column: null,
      expected: study.contentHash,
      snippet: study.contentHash,
    };
  }
  return {
    pointer: "/content_hash",
    code: "SV602",
    severity: "error",
    message: "OSF content_hash is missing.",
    line: null,
    column: null,
    expected: null,
    snippet: "",
  };
}

export function integrityOf(study: Record<string, unknown>): IntegrityStatus {
  const actual = study.content_hash;
  if (typeof actual !== "string") return "unverified";
  const actualHex = contentHashHex(actual);
  if (!actualHex) return "unverified";
  const digestHex = contentHashHex(canonicalContentHash(study));
  return digestHex === actualHex ? "self-consistent" : "unverified";
}

export function normalizeSha256Pin(pin: string): string | null {
  const trimmed = pin.trim().toLowerCase();
  const hex = trimmed.startsWith("sha256:") ? trimmed.slice("sha256:".length) : trimmed;
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

function readPath(data: unknown, instancePath: string): unknown {
  let current = data;
  for (const part of instancePath.split("/").filter(Boolean)) {
    if (!current || typeof current !== "object") return undefined;
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function expectedFrom(params: Record<string, unknown>): string | null {
  if (typeof params.missingProperty === "string") return params.missingProperty;
  if (Array.isArray(params.allowedValues)) return params.allowedValues.map(String).join(" | ");
  if ("allowedValue" in params) return JSON.stringify(params.allowedValue);
  if (typeof params.type === "string") return params.type;
  if (typeof params.pattern === "string") return params.pattern;
  if (typeof params.additionalProperty === "string") return `without ${params.additionalProperty}`;
  if (typeof params.limit === "number") return String(params.limit);
  return null;
}

function formatSchemaMessage(data: unknown, error: SchemaFailure): string {
  const path = error.instancePath || "";
  const missing = typeof error.params.missingProperty === "string" ? error.params.missingProperty : undefined;
  if (path.endsWith("/role") && (error.keyword === "enum" || error.keyword === "const")) {
    return `Unknown language role ${JSON.stringify(readPath(data, path))}. Expected hebrew, septuagint, new-testament, or aramaic.`;
  }
  if (path.endsWith("/relationship_type") && error.keyword === "enum") {
    return `Unknown relationship type ${JSON.stringify(readPath(data, path))}. Expected ${[...VALID_RELATIONSHIPS].join(", ")}.`;
  }
  if (path === "/content_hash" && (error.keyword === "pattern" || error.keyword === "type")) {
    return "Malformed content_hash. Expected 64 lowercase hex characters, optionally prefixed with sha256:.";
  }
  if (error.keyword === "pattern" && readPath(data, path) === "") {
    return `Malformed OSF payload at ${path || "/"}: omit this optional property instead of setting an empty string.`;
  }
  if (path === "/osf_version" && (error.keyword === "const" || error.keyword === "enum")) {
    return `Unsupported OSF version ${JSON.stringify(readPath(data, path))}. This app reads OSF v1 (1.0) only.`;
  }
  if (error.keyword === "required" && missing) {
    return `Malformed OSF payload: missing required field ${missing}.`;
  }
  const where = path || "/";
  return `Malformed OSF payload at ${where}: ${error.message || "invalid"}.`;
}

function snippetAt(text: string, line: number | null, column: number | null = null): string {
  if (!line) return "";
  const source = text.split("\n")[line - 1] ?? "";
  if (!column) return source.trim().slice(0, 240);
  const at = Math.max(0, column - 1);
  return source.slice(Math.max(0, at - 48), at + 96).trim().slice(0, 240);
}

function issueAt(
  text: string,
  pointer: string,
  message: string,
  expected: string | null = null,
  extra: Pick<StudyIssue, "code" | "severity"> = {},
): StudyIssue {
  const located = locatePointer(text, pointer);
  return {
    pointer: pointer || "/",
    message,
    line: located?.line ?? null,
    column: located?.column ?? null,
    expected,
    snippet: snippetAt(text, located?.line ?? null, located?.column ?? null),
    ...extra,
  };
}

export class OsfSemanticError extends Error {
  readonly issues: RawFinding[];

  constructor(issues: RawFinding[]) {
    super(issues[0]?.message ?? "OSF semantic validation failed.");
    this.name = "OsfSemanticError";
    this.issues = issues;
  }
}

let validationSnippets = 0;

/** Test hook: how many validation snippets were built since the last reset. */
export function resetValidationWork(): void {
  validationSnippets = 0;
}

/** Test hook: snippets resolved by the capped locator, not by schema rows. */
export function validationSnippetCount(): number {
  return validationSnippets;
}

function snippetFromLines(lines: readonly string[], line: number | null, column: number | null): string {
  validationSnippets += 1;
  if (!line) return "";
  const source = lines[line - 1] ?? "";
  if (!column) return source.trim().slice(0, 240);
  const at = Math.max(0, column - 1);
  return source.slice(Math.max(0, at - 48), at + 96).trim().slice(0, 240);
}

function locatedFindings(text: string, findings: RawFinding[]): StudyIssue[] {
  const pending = findings.filter((finding) => finding.sourceIndex == null);
  const locations = locatePointers(
    text,
    pending.map((finding) => finding.pointer),
  );
  const lines = text.split("\n");
  return findings.map((finding) => {
    const located =
      finding.sourceIndex != null
        ? indexToLineColumn(text, finding.sourceIndex)
        : (locations.get(finding.pointer || "/") ?? null);
    const line = located?.line ?? null;
    const column = located?.column ?? null;
    return {
      pointer: finding.pointer || "/",
      message: finding.message,
      line,
      column,
      expected: finding.expected,
      code: finding.code,
      severity: finding.severity,
      snippet: snippetFromLines(lines, line, column),
    };
  });
}

function parseFailure(text: string, error: unknown): StudyIssue {
  const message = error instanceof Error ? error.message : "The file is not JSON.";
  const position = /position (\d+)/.exec(message);
  const at = indexToLineColumn(text, position ? Number(position[1]) : 0);
  return {
    pointer: "/",
    message: `Malformed OSF payload: the file is not JSON. ${message}`,
    line: at.line,
    column: at.column,
    expected: null,
  };
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function isOsfV1(data: unknown): data is Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return obj.osf_version === "1.0" && Array.isArray(obj.passages);
}

function looksLikeOsf(obj: Record<string, unknown>): boolean {
  return "osf_version" in obj || "word_studies" in obj || "content_hash" in obj || "rabbinic_notes" in obj;
}

/**
 * Normalise a validated OSF v1 document, or a built-in file that already passed CI.
 * External callers must use loadStudy, which never treats a non-OSF object as a legacy study.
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
    if (obj.osf_version !== "1.0") {
      throw new Error("Malformed OSF payload: missing osf_version 1.0.");
    }
    if ("content_hash" in obj && (typeof obj.content_hash !== "string" || !HASH_PATTERN.test(obj.content_hash))) {
      throw new Error("Malformed content_hash. Expected 64 lowercase hex characters, optionally prefixed with sha256:.");
    }
    const semantic = lintOsfSemantics(obj);
    if (semantic.errors.length) throw new OsfSemanticError(semantic.errors);
    const study = normalizeOsf(obj);
    study.integrity = integrityOf(obj);
    return study;
  }

  throw new Error("This file is not an Open Study Format (OSF v1) document.");
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function firstList(source: Record<string, unknown>, snake: string, camel: string, osf = false): string[] {
  if (Array.isArray(source[snake])) return stringList(source[snake]);
  if (!osf && Array.isArray(source[camel])) return stringList(source[camel]);
  return [];
}

function unassignedTopic(id: string, passages: Passage[]): Topic {
  return {
    id,
    number: "–",
    title: "Unassigned",
    summary: "Passages with a missing or unknown topic.",
    themes: [],
    passages,
  };
}

/** Avoid colliding with a real topic that already uses "unassigned". */
function freshTopicId(used: Set<string>, base: string): string {
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function normalizeOsf(obj: Record<string, unknown>): Study {
  const osf = obj.osf_version === "1.0";
  const rights = (obj.rights && typeof obj.rights === "object" ? obj.rights : {}) as Record<string, unknown>;
  const evidenceRaw = (obj.evidence && typeof obj.evidence === "object" ? obj.evidence : null) as Record<
    string,
    unknown
  > | null;

  const rawPassages = Array.isArray(obj.passages) ? (obj.passages as Record<string, unknown>[]) : [];
  const passages: Passage[] = rawPassages.map((p, idx) => ({
    id: String(p.id ?? `p-${idx + 1}`),
    topicId: String(osf ? (p.topic_id ?? "") : (p.topic_id ?? p.topicId ?? "")),
    reference: String(p.reference ?? ""),
    book: String(p.book ?? "Scripture"),
    translation: String(p.translation ?? rights.scripture_translation ?? "Public Domain"),
    title: String(p.title ?? p.reference ?? `Passage ${idx + 1}`),
    lead: String(p.lead ?? ""),
    text: String(p.text ?? ""),
    themes: stringList(p.themes),
    locationIds: firstList(p, "location_ids", "locationIds", osf),
    wordBridgeIds: firstList(p, "word_bridge_ids", "wordBridgeIds", osf),
    rabbinicIds: firstList(p, "rabbinic_ids", "rabbinicIds", osf),
    parallelIds: firstList(p, "parallel_ids", "parallelIds", osf),
  }));

  const rawTopics = Array.isArray(obj.topics) ? (obj.topics as Record<string, unknown>[]) : [];
  const topics: Topic[] = rawTopics.map((t, idx) => {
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
  const dangling = passages.filter((p) => !assigned.has(p.id));
  if (topics.length === 0 || dangling.length > 0) {
    const bucketId = freshTopicId(new Set(topics.map((topic) => topic.id)), "unassigned");
    for (const passage of dangling) passage.topicId = bucketId;
    topics.push(unassignedTopic(bucketId, dangling));
  }

  const rawWords = Array.isArray(obj.word_studies)
    ? (obj.word_studies as Record<string, unknown>[])
    : !osf && Array.isArray(obj.wordBridges)
      ? (obj.wordBridges as Record<string, unknown>[])
      : [];

  const wordBridges: WordBridge[] = rawWords.map((w, idx) => ({
    id: String(w.id ?? `wb-${idx + 1}`),
    title: String(w.title ?? ""),
    summary: String(w.summary ?? ""),
    relationshipType: asRelationship(osf ? w.relationship_type : (w.relationship_type ?? w.relationshipType)),
    keywords: stringList(w.keywords),
    passageIds: firstList(w, "passage_ids", "passageIds", osf),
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
    : !osf && Array.isArray(obj.rabbinicVoices)
      ? (obj.rabbinicVoices as Record<string, unknown>[])
      : [];

  const rabbinicVoices: RabbinicVoice[] = rawRabbinic.map((r, idx) => ({
    id: String(r.id ?? `rv-${idx + 1}`),
    heading: String(r.heading ?? r.citation ?? ""),
    citation: String(r.citation ?? ""),
    work: String(r.work ?? ""),
    edition: String(r.edition ?? ""),
    summary: String(r.summary ?? ""),
    sefariaUrl: String(osf ? (r.sefaria_url ?? "") : (r.sefaria_url ?? r.sefariaUrl ?? "")),
    links: Array.isArray(r.links)
      ? (r.links as Record<string, unknown>[]).map((l) => ({
          label: String(l.label ?? "Source"),
          url: String(l.url ?? ""),
        }))
      : [],
    passageIds: firstList(r, "passage_ids", "passageIds", osf),
    topicIds: firstList(r, "topic_ids", "topicIds", osf),
  }));

  const rawParallels = Array.isArray(obj.ancient_parallels)
    ? (obj.ancient_parallels as Record<string, unknown>[])
    : !osf && Array.isArray(obj.ancientParallels)
      ? (obj.ancientParallels as Record<string, unknown>[])
      : [];

  const ancientParallels: AncientParallel[] = rawParallels.map((ap, idx) => ({
    id: String(ap.id ?? `ap-${idx + 1}`),
    title: String(ap.title ?? ""),
    citation: String(ap.citation ?? ""),
    tradition: String(ap.tradition ?? ""),
    dateLabel: String(osf ? (ap.date_label ?? "") : (ap.date_label ?? ap.dateLabel ?? "")),
    summary: String(ap.summary ?? ""),
    explanation: String(ap.explanation ?? ""),
    sourceUrl: String(osf ? (ap.source_url ?? "") : (ap.source_url ?? ap.sourceUrl ?? "")),
    passageIds: firstList(ap, "passage_ids", "passageIds", osf),
    locationIds: firstList(ap, "location_ids", "locationIds", osf),
  }));

  const rawLocations = Array.isArray(obj.locations) ? (obj.locations as Record<string, unknown>[]) : [];
  const locations: Location[] = rawLocations.map((loc, idx) => ({
    id: String(loc.id ?? `loc-${idx + 1}`),
    ancientName: String(osf ? (loc.ancient_name ?? "") : (loc.ancient_name ?? loc.ancientName ?? "")),
    modernName: String(osf ? (loc.modern_name ?? "") : (loc.modern_name ?? loc.modernName ?? "")),
    country: String(loc.country ?? ""),
    latitude: typeof loc.latitude === "number" ? loc.latitude : null,
    longitude: typeof loc.longitude === "number" ? loc.longitude : null,
    pinned: Boolean(loc.pinned ?? (typeof loc.latitude === "number" && typeof loc.longitude === "number")),
    identification: typeof loc.identification === "string" ? loc.identification : "",
    role: String(loc.role ?? ""),
    passageIds: firstList(loc, "passage_ids", "passageIds", osf),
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
  const bridgesById = new Map(wordBridges.map((item) => [item.id, item]));
  const voicesById = new Map(rabbinicVoices.map((item) => [item.id, item]));
  const parallelsById = new Map(ancientParallels.map((item) => [item.id, item]));
  const locationsById = new Map(locations.map((item) => [item.id, item]));
  const remember = (list: string[], id: string) => {
    if (!list.includes(id)) list.push(id);
  };
  for (const passage of passages) {
    for (const id of passage.wordBridgeIds) {
      const bridge = bridgesById.get(id);
      if (bridge) remember(bridge.passageIds, passage.id);
    }
    for (const id of passage.rabbinicIds) {
      const voice = voicesById.get(id);
      if (voice) remember(voice.passageIds, passage.id);
    }
    for (const id of passage.parallelIds) {
      const parallel = parallelsById.get(id);
      if (parallel) remember(parallel.passageIds, passage.id);
    }
    for (const id of passage.locationIds) {
      const location = locationsById.get(id);
      if (location) remember(location.passageIds, passage.id);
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
    studyNumber: Number(osf ? (obj.study_number ?? 1) : (obj.study_number ?? obj.studyNumber ?? 1)),
    edition: String(obj.edition ?? "OSF v1"),
    subtitle: String(obj.subtitle ?? obj.summary ?? ""),
    language: String(obj.language ?? "en"),
    scriptureTranslation: String(
      rights.scripture_translation ?? (osf ? "Public Domain" : (obj.scriptureTranslation ?? "Public Domain")),
    ),
    copyrightNotice: String(rights.copyright_notice ?? (osf ? "" : (obj.copyrightNotice ?? ""))),
    rightsLicense: typeof rights.license === "string" ? rights.license : undefined,
    publisherProfile: typeof rights.publisher_profile === "string" ? rights.publisher_profile : undefined,
    provenance: String(
      rights.provenance ?? (osf ? "" : (obj.provenance ?? "Loaded as Open Study Format (OSF v1) JSON.")),
    ),
    summary: String(obj.summary ?? ""),
    topics,
    wordBridges,
    rabbinicVoices,
    ancientParallels,
    locations,
    bibliography: stringList(obj.bibliography),
  };
}

function namespaceExternal(study: Study, raw: Record<string, unknown>, origin: StudyOrigin, sourceUrl?: string): void {
  const hex = (study.contentHash ?? canonicalContentHash(raw)).replace(/^sha256:/, "");
  study.originalId = study.id;
  study.id = `ext:${hex.slice(0, 12)}:${study.originalId}`;
  study.origin = origin;
  if (sourceUrl) {
    study.sourceUrl = sourceUrl;
    study.sourceHost = new URL(sourceUrl).hostname;
  }
}

function finishStudy(study: Study, origin: StudyOrigin): void {
  study.origin = study.origin ?? origin;
  study.rabbinicVerified = study.origin === "builtin" && evidenceTone(study) === "checked";
}

/**
 * Single import pipeline. Returns a normalised study or a structured issue list.
 * Remote and local inputs are schema-checked and never normalised as legacy studies.
 * State must be committed only when `ok` is true.
 */
export async function loadStudy(rawText: string, origin: StudyOrigin, options: LoadStudyOptions = {}): Promise<LoadStudyResult> {
  if (byteLength(rawText) > MAX_STUDY_BYTES) {
    return failed("This study exceeds the 5 MB safety limit.", [
      {
        pointer: "/",
        message: "This study exceeds the 5 MB safety limit.",
        line: null,
        column: null,
        expected: String(MAX_STUDY_BYTES),
      },
    ]);
  }
  const text = stripLeadingUtf8Bom(rawText);

  if (jsonContainerDepth(text) > MAX_JSON_DEPTH) {
    const message = `This OSF document nests deeper than ${MAX_JSON_DEPTH} levels.`;
    return failed(message, [
      issueAt(text, "/", message, String(MAX_JSON_DEPTH), { code: "SV605", severity: "error" }),
    ]);
  }
  const duplicateKeys = duplicateKeyFindings(text);
  if (duplicateKeys.length) {
    const issues = locatedFindings(text, duplicateKeys.slice(0, VALIDATION_ROW_CAP));
    return failed("This OSF file failed validation.", issues, duplicateKeys.length);
  }

  const portable = integerFindings(text);
  if (portable.length) {
    const issues = locatedFindings(text, portable.slice(0, VALIDATION_ROW_CAP));
    return failed("This OSF file failed validation.", issues, portable.length);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const failure = parseFailure(text, error);
    return failed(failure.message, [failure]);
  }

  const semantic = lintOsfSemantics(data);
  const semanticFatal = semantic.errors;

  if (origin !== "builtin") {
    const record = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    const claimsOsf = record?.osf_version === "1.0";
    const schema = await schemaIssues(text, data);
    if (!claimsOsf) {
      const banner = "This file is not an Open Study Format (OSF v1) document.";
      const issues = schema.issues.length ? schema.issues : [issueAt(text, "/", banner)];
      return failed(banner, issues, schema.issues.length ? schema.totalIssues : issues.length);
    }
    if (schema.totalIssues || !isOsfV1(data)) {
      const banner = "This OSF file failed validation.";
      const base = schema.issues.length
        ? schema.issues
        : [issueAt(text, "/passages", "Malformed OSF payload: passages must be an array.", "array")];
      const room = Math.max(0, VALIDATION_ROW_CAP - base.length);
      const issues = [...base, ...locatedFindings(text, semanticFatal.slice(0, room))].slice(0, VALIDATION_ROW_CAP);
      return failed(banner, issues, (schema.totalIssues || base.length) + semanticFatal.length);
    }
  }

  if (semanticFatal.length) {
    return failed(
      "This OSF file failed validation.",
      locatedFindings(text, semanticFatal.slice(0, VALIDATION_ROW_CAP)),
      semanticFatal.length,
    );
  }

  let study: Study;
  try {
    study = parseStudyPayload(data);
  } catch (error) {
    if (error instanceof OsfSemanticError) {
      const issues = locatedFindings(text, error.issues.slice(0, VALIDATION_ROW_CAP));
      return failed("This OSF file failed validation.", issues, error.issues.length);
    }
    const message = error instanceof Error ? error.message : "The study could not be normalised.";
    return failed(message, [issueAt(text, "/", message)]);
  }

  if (origin !== "builtin") {
    const raw = data as Record<string, unknown>;
    const pin = options.pin?.trim() ? normalizeSha256Pin(options.pin) : null;
    if (options.pin?.trim() && !pin) {
      const message = "The sha256 pin in the link is not a 64-character hex digest.";
      return failed(message, [issueAt(text, "/content_hash", message, options.pin)]);
    }
    if (pin) {
      const declared = (study.contentHash ?? "").replace(/^sha256:/, "");
      const pinMismatch = declared !== pin;
      const inconsistent = study.integrity !== "self-consistent";
      if (pinMismatch || inconsistent) {
        const message = pinMismatch
          ? "The sha256 pin does not match this study's content hash."
          : "The sha256 pin matches the declared content_hash, but that hash is not self-consistent with the study.";
        return failed(`${message} The study was not loaded.`, [issueAt(text, "/content_hash", message, `sha256:${pin}`)]);
      }
      study.integrity = "pin-verified";
    }
    namespaceExternal(study, raw, origin, options.sourceUrl);
  }

  finishStudy(study, origin);
  if (options.embedded) {
    study.embedded = true;
    if (options.osfGz) study.osfGz = options.osfGz;
  }
  rememberStudySource(study.id, text);
  const totalWarnings = semantic.warnings.length;
  const warnings = locatedFindings(text, semantic.warnings.slice(0, VALIDATION_ROW_CAP));
  if (data && typeof data === "object" && !Array.isArray(data) && contentHashStatus(text, data as Record<string, unknown>) === "legacy") {
    warnings.push(
      issueAt(
        text,
        "/content_hash",
        "OSF content_hash matches the legacy canonical JSON hash, not RFC 8785.",
        "sha256:<64 hex>",
        { code: "SV606", severity: "warning" },
      ),
    );
  }
  return { ok: true, study, warnings, totalWarnings };
}

async function schemaIssues(text: string, data: unknown): Promise<{ totalIssues: number; issues: StudyIssue[] }> {
  const { validateOsfDocument } = await import("./osf-validate");
  const errors = validateOsfDocument(data);
  const shown = errors.slice(0, VALIDATION_ROW_CAP);
  const pointers = shown.map((error) => error.instancePath || "/");
  const locations = locatePointers(text, pointers);
  const issues = shown.map((error) => {
    const pointer = error.instancePath || "/";
    const located = locations.get(pointer) ?? null;
    return {
      pointer,
      message: formatSchemaMessage(data, error),
      line: located?.line ?? null,
      column: located?.column ?? null,
      expected: expectedFrom(error.params),
      code: "SV601",
      severity: "error" as const,
      snippet: snippetAt(text, located?.line ?? null, located?.column ?? null),
    };
  });
  return { totalIssues: errors.length, issues };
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
  if (parts.length < 5 || (parts[2] !== "blob" && parts[2] !== "raw")) return rawUrl;
  const [owner, repo, , ref, ...rest] = parts;
  const path = rest.map((segment) => encodeURIComponent(segment)).join("/");
  return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${path}`;
}

function normaliseHost(hostname: string): string {
  const bare = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return bare.endsWith(".") ? bare.slice(0, -1) : bare;
}

function parseIPv4(host: string): number | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const parts = match.slice(1).map((part) => {
    if (part.length > 1 && part.startsWith("0")) return Number.NaN;
    return Number(part);
  });
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function inCidrV4(ip: number, base: number, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((ip & mask) >>> 0) === ((base & mask) >>> 0);
}

const IPV4_BLOCKLIST: Array<[number, number]> = [
  [parseIPv4("0.0.0.0")!, 8],
  [parseIPv4("10.0.0.0")!, 8],
  [parseIPv4("100.64.0.0")!, 10],
  [parseIPv4("127.0.0.0")!, 8],
  [parseIPv4("169.254.0.0")!, 16],
  [parseIPv4("172.16.0.0")!, 12],
  [parseIPv4("192.168.0.0")!, 16],
];

function blockedIPv4(ip: number): boolean {
  return IPV4_BLOCKLIST.some(([base, bits]) => inCidrV4(ip, base, bits));
}

function parseIPv6(host: string): number[] | null {
  let input = host;
  const v4tail = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(input);
  if (v4tail) {
    const ip4 = parseIPv4(v4tail[2]);
    if (ip4 == null) return null;
    const hi = (ip4 >>> 16) & 0xffff;
    const lo = ip4 & 0xffff;
    input = `${v4tail[1]}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = input.split("::");
  if (halves.length > 2) return null;
  const expand = (part: string): number[] => (part ? part.split(":").map((piece) => Number.parseInt(piece, 16)) : []);
  const head = expand(halves[0]);
  const tail = halves.length === 2 ? expand(halves[1]) : [];
  if ([...head, ...tail].some((part) => !Number.isInteger(part) || part < 0 || part > 0xffff)) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

function ipv6Matches(host: number[], network: number[], bits: number): boolean {
  let remaining = bits;
  for (let i = 0; i < 8 && remaining > 0; i += 1) {
    const take = Math.min(16, remaining);
    const mask = take === 16 ? 0xffff : (0xffff << (16 - take)) & 0xffff;
    if ((host[i] & mask) !== (network[i] & mask)) return false;
    remaining -= take;
  }
  return true;
}

function blockedIPv6(groups: number[]): boolean {
  if (groups.every((part) => part === 0)) return true;
  const v4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (v4Mapped) {
    const ip4 = ((groups[6] << 16) | groups[7]) >>> 0;
    if (blockedIPv4(ip4)) return true;
  }
  if (groups.every((part, index) => part === (index === 7 ? 1 : 0))) return true;
  if (ipv6Matches(groups, [0xfc00, 0, 0, 0, 0, 0, 0, 0], 7)) return true;
  if (ipv6Matches(groups, [0xfe80, 0, 0, 0, 0, 0, 0, 0], 10)) return true;
  return false;
}

/** True for loopback, private, link-local, unspecified, and single-label hosts. Digit-leading public names are not addresses. */
export function isBlockedStudyHost(hostname: string): boolean {
  const host = normaliseHost(hostname);
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan")
  ) {
    return true;
  }
  const ipv4 = parseIPv4(host);
  if (ipv4 != null) return blockedIPv4(ipv4);
  if (host.includes(":")) {
    const ipv6 = parseIPv6(host);
    if (!ipv6) return true;
    return blockedIPv6(ipv6);
  }
  return !host.includes(".");
}

/**
 * Validate external ?study= URLs strictly: HTTPS only, no private/loopback/link-local hosts.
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
  if (isBlockedStudyHost(parsed.hostname)) {
    throw new Error("Private or loopback study URLs are not permitted.");
  }
  return parsed;
}


/**
 * Browsers expose cross-origin redirects as an opaque response: status 0 and
 * type "opaqueredirect", with no readable Location header. Same-origin manual
 * redirects keep status 3xx. Both are refused. A study URL has to be the
 * public https document itself.
 */
export function responseIsRedirect(response: { status: number; type?: string }): boolean {
  return response.type === "opaqueredirect" || response.status === 0 || (response.status >= 300 && response.status < 400);
}

/** Fetch one public https study URL and refuse every redirect. */
export async function fetchStudyDirect(url: URL, signal: AbortSignal): Promise<Response> {
  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json, text/plain;q=0.9" },
    redirect: "manual",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (responseIsRedirect(response)) {
    throw new Error(
      "The study URL redirected. Open a direct public https URL. This workspace does not follow redirects.",
    );
  }
  return response;
}

function abortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function whenAborted(signal: AbortSignal): { promise: Promise<never>; stop: () => void } {
  let stop = (): void => undefined;
  const promise = new Promise<never>((_resolve, reject) => {
    const onAbort = () => reject(abortError());
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    stop = () => {
      signal.removeEventListener("abort", onAbort);
    };
  });
  promise.catch(() => undefined);
  return { promise, stop };
}

/** Read a response body with strict UTF-8, stopping once the byte cap is crossed. */
export async function readResponseTextCapped(
  response: Response,
  signal?: AbortSignal,
  maxBytes = MAX_STUDY_BYTES,
): Promise<string> {
  if (signal?.aborted) throw abortError();
  const declared = response.headers.get("content-length");
  if (declared !== null && declared !== "" && Number(declared) > maxBytes) throw new StudySizeError();
  const body = response.body;
  if (!body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (signal?.aborted) throw abortError();
    if (buffer.byteLength > maxBytes) throw new StudySizeError();
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
  }
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let total = 0;
  let text = "";
  const aborted = signal ? whenAborted(signal) : null;
  try {
    while (true) {
      if (signal?.aborted) throw abortError();
      const { done, value } = aborted ? await Promise.race([reader.read(), aborted.promise]) : await reader.read();
      if (signal?.aborted) throw abortError();
      if (done) {
        text += decoder.decode();
        break;
      }
      if (!value?.byteLength) continue;
      total += value.byteLength;
      if (total > maxBytes) throw new StudySizeError();
      text += decoder.decode(value, { stream: true });
    }
    return text;
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    aborted?.stop();
    try {
      reader.releaseLock();
    } catch {
      // cancel() already released the lock.
    }
  }
}

function mediaType(header: string | null): string {
  if (!header) return "";
  return header.split(";")[0].trim().toLowerCase();
}

export async function loadRemoteStudy(
  rawUrl: string,
  pin: string | null,
  signal?: AbortSignal,
  timeoutMs = STUDY_FETCH_TIMEOUT_MS,
): Promise<LoadStudyResult> {
  let url: URL;
  try {
    url = validateStudyUrl(rewriteGitHubBlobUrl(rawUrl));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid study URL.";
    return failed(message, [{ pointer: "/", message, line: null, column: null, expected: "https" }]);
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchStudyDirect(url, combined);
  } catch (error) {
    if (signal?.aborted && isAbortError(error)) throw error;
    if (timeout.aborted || isAbortError(error)) {
      const message = timeout.aborted ? "The study request timed out." : "The study could not be fetched.";
      return failed(message, [{ pointer: "/", message, line: null, column: null, expected: null }]);
    }
    const message = error instanceof Error ? error.message : "The study could not be fetched.";
    return failed(message, [{ pointer: "/", message, line: null, column: null, expected: null }]);
  }
  if (!response.ok) {
    const message = `Could not load study (${response.status} ${response.statusText}).`;
    return failed(message, [{ pointer: "/", message, line: null, column: null, expected: null }]);
  }
  const type = mediaType(response.headers.get("content-type"));
  if (!STUDY_MEDIA_TYPES.has(type)) {
    const message = `The study URL returned ${type}. Expected JSON or text/plain.`;
    return failed(message, [{ pointer: "/", message, line: null, column: null, expected: "application/json or text/plain" }]);
  }
  let text: string;
  try {
    text = await readResponseTextCapped(response, combined);
  } catch (error) {
    if (signal?.aborted && isAbortError(error)) throw error;
    if (timeout.aborted) {
      const message = "The study request timed out.";
      return failed(message, [{ pointer: "/", message, line: null, column: null, expected: null }]);
    }
    if (isAbortError(error)) throw error;
    const message = error instanceof Error ? error.message : "The study could not be read.";
    return failed(message, [{ pointer: "/", message, line: null, column: null, expected: null }]);
  }
  return loadStudy(text, "remote", { sourceUrl: url.toString(), pin });
}

export async function fetchStudyFromUrl(rawUrl: string, signal?: AbortSignal): Promise<Study> {
  const result = await loadRemoteStudy(rawUrl, null, signal);
  if (!result.ok) throw new Error(result.banner);
  return result.study;
}

export function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException || err instanceof Error) && err.name === "AbortError";
}
