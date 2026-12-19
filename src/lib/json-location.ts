/** Map a JSON Pointer into 1-based line and column in the original text. */

export function indexToLineColumn(text: string, index: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(index, text.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function decodePointer(pointer: string): string[] {
  if (!pointer || pointer === "/") return [];
  return pointer
    .split("/")
    .slice(1)
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function pointerKey(pointer: string): string {
  return pointer && pointer !== "" ? pointer : "/";
}

/**
 * Locate every pointer in one forward scan of `text`.
 * Missing pointers map to null. The scan stops once every pointer has been found.
 */
export function locatePointers(
  text: string,
  pointers: readonly string[],
): Map<string, { line: number; column: number } | null> {
  const found = new Map<string, { line: number; column: number } | null>();
  const pending = new Map<string, string[]>();
  for (const pointer of pointers) {
    const key = pointerKey(pointer);
    if (pending.has(key)) continue;
    found.set(key, null);
    pending.set(key, decodePointer(key));
  }
  if (pending.size === 0) return found;

  let i = 0;

  function skipWs(): void {
    while (i < text.length && " \t\r\n".includes(text[i])) i += 1;
  }

  function readString(): void {
    i += 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"') {
        i += 1;
        return;
      }
      if (ch === "\\") {
        const next = text[i + 1];
        i += next === "u" ? 6 : 2;
        continue;
      }
      i += 1;
    }
  }

  function skipPrimitive(): void {
    if (text[i] === '"') {
      readString();
      return;
    }
    while (i < text.length && !" \t\r\n,}]".includes(text[i])) i += 1;
  }

  function mark(path: string[]): void {
    if (pending.size === 0) return;
    for (const [key, target] of pending) {
      if (target.length === path.length && target.every((part, index) => part === path[index])) {
        found.set(key, indexToLineColumn(text, i));
        pending.delete(key);
      }
    }
  }

  function walk(path: string[]): void {
    if (pending.size === 0) return;
    skipWs();
    if (i >= text.length) return;
    mark(path);
    if (pending.size === 0) return;
    const ch = text[i];
    if (ch === "{") {
      walkObject(path);
      return;
    }
    if (ch === "[") {
      walkArray(path);
      return;
    }
    skipPrimitive();
  }

  function walkObject(path: string[]): void {
    i += 1;
    while (i < text.length && pending.size > 0) {
      skipWs();
      if (text[i] === "}") {
        i += 1;
        return;
      }
      if (text[i] !== '"') return;
      const keyStart = i;
      readString();
      const key = JSON.parse(text.slice(keyStart, i)) as string;
      skipWs();
      if (text[i] !== ":") return;
      i += 1;
      walk([...path, key]);
      if (pending.size === 0) return;
      skipWs();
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
  }

  function walkArray(path: string[]): void {
    i += 1;
    let index = 0;
    while (i < text.length && pending.size > 0) {
      skipWs();
      if (text[i] === "]") {
        i += 1;
        return;
      }
      walk([...path, String(index)]);
      if (pending.size === 0) return;
      index += 1;
      skipWs();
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
  }

  walk([]);
  return found;
}

/**
 * Locate the start of the value addressed by `pointer`.
 * Returns null when the pointer does not exist in the text.
 */
export function locatePointer(text: string, pointer: string): { line: number; column: number } | null {
  return locatePointers(text, [pointer]).get(pointerKey(pointer)) ?? null;
}
