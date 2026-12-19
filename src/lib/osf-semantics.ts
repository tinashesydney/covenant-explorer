import { MAX_STUDY_BYTES, StudySizeError } from "./osf-limits";

/** scripture-verify rejects containers nested deeper than this before parsing. */
export const MAX_JSON_DEPTH = 32;

const MAX_SAFE_INTEGER = 9007199254740991n;

export interface RawFinding {
  pointer: string;
  message: string;
  code: string;
  severity: "error" | "warning";
  expected: string | null;
}

const COLLECTIONS = [
  "sources",
  "topics",
  "passages",
  "word_studies",
  "rabbinic_notes",
  "ancient_parallels",
  "locations",
] as const;

/** Legacy studies use camelCase keys for the same OSF collections. */
const COLLECTION_KEYS: Record<(typeof COLLECTIONS)[number], string[]> = {
  sources: ["sources"],
  topics: ["topics"],
  passages: ["passages"],
  word_studies: ["word_studies", "wordBridges"],
  rabbinic_notes: ["rabbinic_notes", "rabbinicVoices"],
  ancient_parallels: ["ancient_parallels", "ancientParallels"],
  locations: ["locations"],
};

/** Reference field → the collection whose ids may satisfy it. */
const REF_FIELDS: Record<string, (typeof COLLECTIONS)[number]> = {
  topic_id: "topics",
  topicId: "topics",
  topic_ids: "topics",
  topicIds: "topics",
  passage_ids: "passages",
  passageIds: "passages",
  word_bridge_ids: "word_studies",
  wordBridgeIds: "word_studies",
  rabbinic_ids: "rabbinic_notes",
  rabbinicIds: "rabbinic_notes",
  parallel_ids: "ancient_parallels",
  parallelIds: "ancient_parallels",
  location_ids: "locations",
  locationIds: "locations",
};

function pointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function joinPointer(base: string, token: string): string {
  return `${base}/${pointerToken(token)}`;
}

/**
 * Maximum `{` / `[` nesting, ignoring braces inside strings.
 * Iterative, so a deep document cannot overflow the call stack.
 */
export function jsonContainerDepth(text: string): number {
  let depth = 0;
  let maximum = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > maximum) maximum = depth;
    } else if ((char === "}" || char === "]") && depth > 0) {
      depth -= 1;
    }
  }
  return maximum;
}

function skipWhitespace(text: string, index: number): number {
  let i = index;
  while (i < text.length && " \t\r\n".includes(text[i])) i += 1;
  return i;
}

function readJsonString(text: string, index: number): { value: string; index: number } | null {
  if (text[index] !== '"') return null;
  let i = index + 1;
  let value = "";
  while (i < text.length) {
    const char = text[i];
    if (char === '"') return { value, index: i + 1 };
    if (char === "\\") {
      const next = text[i + 1];
      if (next === "u") {
        const hex = text.slice(i + 2, i + 6);
        const code = Number.parseInt(hex, 16);
        if (hex.length === 4 && Number.isInteger(code)) value += String.fromCharCode(code);
        i += 6;
        continue;
      }
      const named: Record<string, string> = {
        '"': '"',
        "\\": "\\",
        "/": "/",
        b: "\b",
        f: "\f",
        n: "\n",
        r: "\r",
        t: "\t",
      };
      value += named[next] ?? next ?? "";
      i += 2;
      continue;
    }
    value += char;
    i += 1;
  }
  return { value, index: i };
}

/**
 * JSON integer tokens whose magnitude exceeds 2^53 − 1.
 * Exponents and fractions stay portable, matching scripture-verify.
 */
export function nonPortableIntegers(text: string): Array<{ pointer: string; literal: string }> {
  const found: Array<{ pointer: string; literal: string }> = [];

  function parseValue(index: number, pointer: string): number {
    let i = skipWhitespace(text, index);
    const char = text[i];
    if (char === "{") return parseObject(i, pointer);
    if (char === "[") return parseArray(i, pointer);
    if (char === '"') return readJsonString(text, i)?.index ?? i;
    if (char === "-" || (char >= "0" && char <= "9")) return parseNumber(i, pointer);
    while (i < text.length && text[i] >= "a" && text[i] <= "z") i += 1;
    return i;
  }

  function parseNumber(index: number, pointer: string): number {
    const start = index;
    let i = index;
    if (text[i] === "-") i += 1;
    const digits = i;
    if (text[i] === "0") i += 1;
    else while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    const integerEnd = i;
    let fractional = false;
    if (text[i] === ".") {
      fractional = true;
      i += 1;
      while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    if (text[i] === "e" || text[i] === "E") {
      fractional = true;
      i += 1;
      if (text[i] === "+" || text[i] === "-") i += 1;
      while (i < text.length && text[i] >= "0" && text[i] <= "9") i += 1;
    }
    if (!fractional && integerEnd > digits) {
      const literal = text.slice(start, integerEnd);
      try {
        const magnitude = BigInt(literal);
        if (magnitude > MAX_SAFE_INTEGER || magnitude < -MAX_SAFE_INTEGER) {
          found.push({ pointer: pointer || "/", literal });
        }
      } catch {
        found.push({ pointer: pointer || "/", literal });
      }
    }
    return i;
  }

  function parseObject(index: number, base: string): number {
    let i = index + 1;
    i = skipWhitespace(text, i);
    if (text[i] === "}") return i + 1;
    while (i < text.length) {
      const before = i;
      i = skipWhitespace(text, i);
      const key = readJsonString(text, i);
      if (!key) return Math.max(i, before + 1);
      i = skipWhitespace(text, key.index);
      if (text[i] === ":") i += 1;
      i = parseValue(i, joinPointer(base, key.value));
      i = skipWhitespace(text, i);
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "}") return i + 1;
      return i > before ? i : before + 1;
    }
    return i;
  }

  function parseArray(index: number, base: string): number {
    let i = index + 1;
    i = skipWhitespace(text, i);
    if (text[i] === "]") return i + 1;
    let item = 0;
    while (i < text.length) {
      const before = i;
      i = parseValue(i, `${base}/${item}`);
      if (i <= before) return before + 1;
      item += 1;
      i = skipWhitespace(text, i);
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "]") return i + 1;
      return i;
    }
    return i;
  }

  parseValue(0, "");
  return found;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function collectionIds(data: Record<string, unknown>, key: (typeof COLLECTIONS)[number]): Set<string> {
  const ids = new Set<string>();
  for (const name of COLLECTION_KEYS[key]) {
    const items = data[name];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const record = asRecord(item);
      if (record && typeof record.id === "string" && record.id) ids.add(record.id);
    }
  }
  if (key === "passages") {
    const topics = data.topics;
    if (Array.isArray(topics)) {
      for (const topic of topics) {
        const record = asRecord(topic);
        if (!record || !Array.isArray(record.passages)) continue;
        for (const passage of record.passages) {
          const nested = asRecord(passage);
          if (nested && typeof nested.id === "string" && nested.id) ids.add(nested.id);
        }
      }
    }
  }
  return ids;
}

function duplicateFindings(data: Record<string, unknown>): RawFinding[] {
  const findings: RawFinding[] = [];
  for (const collection of COLLECTIONS) {
    const name = COLLECTION_KEYS[collection][0];
    const items = data[name];
    if (!Array.isArray(items)) continue;
    const seen = new Map<string, string[]>();
    items.forEach((item, index) => {
      const record = asRecord(item);
      if (!record || typeof record.id !== "string" || !record.id) return;
      const pointer = `/${collection}/${index}/id`;
      const list = seen.get(record.id);
      if (list) list.push(pointer);
      else seen.set(record.id, [pointer]);
    });
    for (const [id, pointers] of seen) {
      if (pointers.length < 2) continue;
      for (const pointer of pointers) {
        const others = pointers.filter((item) => item !== pointer).join(", ");
        findings.push({
          pointer,
          code: "SV604",
          severity: "error",
          expected: id,
          message: `Duplicate id ${JSON.stringify(id)} in ${collection} at ${pointer} (also at ${others}).`,
        });
      }
    }
  }
  return findings;
}

function referenceFindings(data: Record<string, unknown>): RawFinding[] {
  const collections = new Map<string, Set<string>>();
  for (const name of new Set(Object.values(REF_FIELDS))) {
    collections.set(name, collectionIds(data, name));
  }
  const ownedBy = new Map<string, string>();
  for (const [name, ids] of collections) {
    for (const id of ids) if (!ownedBy.has(id)) ownedBy.set(id, name);
  }
  const findings: RawFinding[] = [];

  const consider = (field: string, id: string, pointer: string) => {
    if (!id) return;
    const collection = REF_FIELDS[field];
    if (!collection) return;
    if (collections.get(collection)?.has(id)) return;
    const elsewhere = ownedBy.get(id);
    // An unknown id is not a cross-collection hit. Missing topics stay Unassigned.
    if (!elsewhere || elsewhere === collection) return;
    findings.push({
      pointer,
      code: "SV603",
      severity: "error",
      expected: collection,
      message: `Reference ${JSON.stringify(id)} at ${pointer} is an id in ${elsewhere}, not ${collection}.`,
    });
  };

  const walk = (node: unknown, pointer: string) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${pointer}/${index}`));
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    for (const [key, value] of Object.entries(record)) {
      const child = joinPointer(pointer, key);
      if (!(key in REF_FIELDS)) {
        walk(value, child);
        continue;
      }
      if ((key === "topic_id" || key === "topicId") && typeof value === "string") {
        consider(key, value, child);
        continue;
      }
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          if (typeof item === "string") consider(key, item, `${child}/${index}`);
        });
        continue;
      }
      walk(value, child);
    }
  };

  walk(data, "");
  return findings;
}

function nfcFindings(node: unknown, pointer: string, findings: RawFinding[]): void {
  if (typeof node === "string") {
    if (node.normalize("NFC") !== node) {
      findings.push({
        pointer: pointer || "/",
        code: "NFC",
        severity: "warning",
        expected: "NFC",
        message: "String is not Unicode NFC.",
      });
    }
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => nfcFindings(item, `${pointer}/${index}`, findings));
    return;
  }
  const record = asRecord(node);
  if (!record) return;
  for (const [key, value] of Object.entries(record)) {
    const child = joinPointer(pointer, key);
    if (key.normalize("NFC") !== key) {
      findings.push({
        pointer: child,
        code: "NFC",
        severity: "warning",
        expected: "NFC",
        message: "Object key is not Unicode NFC.",
      });
    }
    nfcFindings(value, child, findings);
  }
}

/** Semantic OSF checks that run before a document is normalised. */
export function lintOsfSemantics(data: unknown): { errors: RawFinding[]; warnings: RawFinding[] } {
  const record = asRecord(data);
  if (!record) return { errors: [], warnings: [] };
  const warnings: RawFinding[] = [];
  nfcFindings(record, "", warnings);
  return {
    errors: [...duplicateFindings(record), ...referenceFindings(record)],
    warnings,
  };
}

export function integerFindings(text: string): RawFinding[] {
  return nonPortableIntegers(text).map((item) => ({
    pointer: item.pointer,
    code: "SV605",
    severity: "error" as const,
    expected: "±(2^53-1)",
    message: `Non-portable JSON integer ${item.literal} is outside ±(2^53-1).`,
  }));
}

export function isGzip(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Stream gzip and stop once the decompressed text crosses the byte ceiling. */
export async function decompressGzipCapped(bytes: Uint8Array, maxBytes = MAX_STUDY_BYTES): Promise<string> {
  if (!isGzip(bytes)) throw new Error("The shared study is not gzip data.");
  const payload = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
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
  }
}

export function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.trim().replace(/ /g, "+").replace(/-/g, "+").replace(/_/g, "/");
  if (normalized.length > MAX_STUDY_BYTES) throw new StudySizeError();
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  let binary: string;
  try {
    binary = atob(normalized + pad);
  } catch {
    throw new Error("The shared study link could not be decoded.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function textFromStudyBytes(bytes: Uint8Array, maxBytes = MAX_STUDY_BYTES): Promise<string> {
  if (isGzip(bytes)) return decompressGzipCapped(bytes, maxBytes);
  if (bytes.byteLength > maxBytes) throw new StudySizeError();
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
