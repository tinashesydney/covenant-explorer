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
  /** Byte index of this finding in the original text, when the scanner already has it. */
  sourceIndex?: number;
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

/** Reference field → the collection whose ids may satisfy it. OSF names only. */
const REF_FIELDS: Record<string, (typeof COLLECTIONS)[number]> = {
  topic_id: "topics",
  topic_ids: "topics",
  passage_ids: "passages",
  word_bridge_ids: "word_studies",
  rabbinic_ids: "rabbinic_notes",
  parallel_ids: "ancient_parallels",
  location_ids: "locations",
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

const MAX_SAFE_DIGITS = MAX_SAFE_INTEGER.toString();

/**
 * True when a JSON number token is an integer outside ±(2^53 − 1).
 * Decimal and exponent spellings count. `32.0`, `1e-7`, and `-0.0` do not.
 * `1e16`, `1e400`, `1.0e16`, and `9007199254740992.0` do.
 * This matches scripture-verify's Decimal check. RFC 8785 may still serialize
 * a safe integer such as `32.0` as `32`.
 */
export function isNonportableIntegerToken(token: string): boolean {
  let body = token;
  if (body.startsWith("-") || body.startsWith("+")) body = body.slice(1);
  let exponent = 0;
  const expIndex = body.search(/[eE]/);
  if (expIndex !== -1) {
    const expPart = body.slice(expIndex + 1);
    if (!/^[+-]?\d+$/.test(expPart)) return false;
    exponent = Number(expPart);
    if (!Number.isFinite(exponent)) return true;
    body = body.slice(0, expIndex);
  }
  const dot = body.indexOf(".");
  let digits = body;
  if (dot !== -1) {
    digits = body.slice(0, dot) + body.slice(dot + 1);
    exponent -= body.length - dot - 1;
  }
  if (!/^\d+$/.test(digits)) return false;
  digits = digits.replace(/^0+(?=\d)/, "");
  if (exponent < 0) {
    const fraction = -exponent;
    if (fraction >= digits.length) return false;
    if (!/^0+$/.test(digits.slice(digits.length - fraction))) return false;
    digits = digits.slice(0, digits.length - fraction).replace(/^0+(?=\d)/, "") || "0";
    exponent = 0;
  }
  if (/^0+$/.test(digits)) return false;
  const length = digits.length + exponent;
  if (length > MAX_SAFE_DIGITS.length) return true;
  if (length < MAX_SAFE_DIGITS.length) return false;
  const full = exponent === 0 ? digits : digits + "0".repeat(exponent);
  return full > MAX_SAFE_DIGITS;
}

/**
 * JSON number tokens whose integer value exceeds ±(2^53 − 1), including
 * exponent and trailing-decimal spellings. Matches scripture-verify SV605.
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
    const literal = text.slice(start, i);
    if ((integerEnd > digits || fractional) && isNonportableIntegerToken(literal)) {
      found.push({ pointer: pointer || "/", literal });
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
  const items = data[COLLECTION_KEYS[key][0]];
  if (!Array.isArray(items)) return ids;
  for (const item of items) {
    const record = asRecord(item);
    if (record && typeof record.id === "string") ids.add(record.id);
  }
  return ids;
}

/** Drop one leading U+FEFF so a Windows UTF-8 BOM parses like a Unix file. */
export function stripLeadingUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** JSON.parse keeps the last duplicate key. OSF rejects the document instead. */
export function duplicateKeyFindings(text: string): RawFinding[] {
  const findings: RawFinding[] = [];
  let i = 0;
  const skip = () => {
    while (i < text.length && " \t\r\n".includes(text[i])) i += 1;
  };
  const readString = (): string | null => {
    const parsed = readJsonString(text, i);
    if (!parsed) return null;
    i = parsed.index;
    return parsed.value;
  };
  const skipValue = (pointer: string) => {
    const before = i;
    skip();
    const char = text[i];
    if (char === "{") {
      parseObject(pointer);
    } else if (char === "[") {
      parseArray(pointer);
    } else if (char === '"') {
      readString();
    } else {
      while (i < text.length && !",}]".includes(text[i]) && !" \t\r\n".includes(text[i])) i += 1;
    }
    if (i <= before) i = before + 1;
  };
  const parseObject = (pointer: string) => {
    i += 1;
    const seen = new Set<string>();
    skip();
    if (text[i] === "}") {
      i += 1;
      return;
    }
    while (i < text.length) {
      skip();
      const keyStart = i;
      const key = readString();
      if (key === null) return;
      const keyPointer = joinPointer(pointer, key);
      if (seen.has(key)) {
        findings.push({
          pointer: keyPointer,
          sourceIndex: keyStart,
          code: "SV601",
          severity: "error",
          expected: key,
          message: `Duplicate JSON object key ${JSON.stringify(key)} at ${keyPointer}.`,
        });
      } else seen.add(key);
      skip();
      if (text[i] === ":") i += 1;
      skipValue(keyPointer);
      skip();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "}") {
        i += 1;
        return;
      }
      return;
    }
  };
  const parseArray = (pointer: string) => {
    i += 1;
    skip();
    if (text[i] === "]") {
      i += 1;
      return;
    }
    let index = 0;
    while (i < text.length) {
      skipValue(`${pointer}/${index}`);
      index += 1;
      skip();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "]") {
        i += 1;
        return;
      }
      return;
    }
  };
  skip();
  if (text[i] === "{") parseObject("");
  else if (text[i] === "[") parseArray("");
  return findings;
}

function duplicateFindings(data: Record<string, unknown>): RawFinding[] {
  const found: Array<{ id: string; pointer: string }> = [];
  const walk = (node: unknown, pointer: string) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${pointer}/${index}`));
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    if (typeof record.id === "string") found.push({ id: record.id, pointer: pointer || "/" });
    for (const [key, value] of Object.entries(record)) walk(value, joinPointer(pointer, key));
  };
  walk(data, "");
  const findings: RawFinding[] = [];
  const seen = new Map<string, string>();
  for (const item of found) {
    const previous = seen.get(item.id);
    if (previous !== undefined) {
      findings.push({
        pointer: item.pointer,
        code: "SV604",
        severity: "error",
        expected: item.id,
        message: `Duplicate OSF id ${JSON.stringify(item.id)} at ${item.pointer} (first seen at ${previous}).`,
      });
      continue;
    }
    seen.set(item.id, item.pointer);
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
    const collection = REF_FIELDS[field];
    if (!collection) return;
    if (collections.get(collection)?.has(id)) return;
    const elsewhere = ownedBy.get(id);
    const message = elsewhere
      ? `Reference ${JSON.stringify(id)} at ${pointer} is an id in ${elsewhere}, not ${collection}.`
      : `Dangling ${pointer.split("/").pop()} ${JSON.stringify(id)} at ${pointer}; expected an id in ${collection}.`;
    findings.push({
      pointer,
      code: "SV603",
      severity: "error",
      expected: collection,
      message,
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

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function surrogateFindings(node: unknown, pointer: string, findings: RawFinding[]): void {
  if (typeof node === "string") {
    if (hasLoneSurrogate(node)) {
      findings.push({
        pointer: pointer || "/",
        code: "SV605",
        severity: "error",
        expected: "well-formed Unicode",
        message: `Lone UTF-16 surrogate is not portable JSON at ${pointer || "/"}.`,
      });
    }
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => surrogateFindings(item, `${pointer}/${index}`, findings));
    return;
  }
  const record = asRecord(node);
  if (!record) return;
  for (const [key, value] of Object.entries(record)) {
    if (hasLoneSurrogate(key)) {
      findings.push({
        pointer: joinPointer(pointer, key),
        code: "SV605",
        severity: "error",
        expected: "well-formed Unicode",
        message: `Lone UTF-16 surrogate is not portable JSON at ${joinPointer(pointer, key)}.`,
      });
    }
    surrogateFindings(value, joinPointer(pointer, key), findings);
  }
}

function nfcFindings(node: unknown, pointer: string, findings: RawFinding[]): void {
  if (typeof node === "string") {
    if (node.normalize("NFC") !== node) {
      findings.push({
        pointer: pointer || "/",
        code: "SV607",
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
        code: "SV607",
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
  const surrogates: RawFinding[] = [];
  nfcFindings(record, "", warnings);
  surrogateFindings(record, "", surrogates);
  return {
    errors: [...duplicateFindings(record), ...referenceFindings(record), ...surrogates],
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
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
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
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
