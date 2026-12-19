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

/**
 * Locate the start of the value addressed by `pointer`.
 * Returns null when the pointer does not exist in the text.
 */
export function locatePointer(text: string, pointer: string): { line: number; column: number } | null {
  const target = decodePointer(pointer);
  let i = 0;

  function skipWs(): void {
    while (i < text.length && " \t\r\n".includes(text[i])) i += 1;
  }

  function samePath(path: string[]): boolean {
    return path.length === target.length && path.every((part, index) => part === target[index]);
  }

  function readString(): string {
    i += 1;
    let out = "";
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"') {
        i += 1;
        return out;
      }
      if (ch === "\\") {
        const next = text[i + 1];
        if (next === "u") {
          out += String.fromCharCode(Number.parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
          continue;
        }
        const map: Record<string, string> = {
          b: "\b",
          f: "\f",
          n: "\n",
          r: "\r",
          t: "\t",
          '"': '"',
          "\\": "\\",
          "/": "/",
        };
        out += map[next] ?? next ?? "";
        i += 2;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  }

  function skipPrimitive(): void {
    if (text[i] === '"') {
      readString();
      return;
    }
    while (i < text.length && !" \t\r\n,}]".includes(text[i])) i += 1;
  }

  function walk(path: string[]): { line: number; column: number } | null {
    skipWs();
    if (i >= text.length) return null;
    if (samePath(path)) return indexToLineColumn(text, i);
    const ch = text[i];
    if (ch === "{") return walkObject(path);
    if (ch === "[") return walkArray(path);
    skipPrimitive();
    return null;
  }

  function walkObject(path: string[]): { line: number; column: number } | null {
    i += 1;
    while (i < text.length) {
      skipWs();
      if (text[i] === "}") {
        i += 1;
        return null;
      }
      if (text[i] !== '"') return null;
      const key = readString();
      skipWs();
      if (text[i] !== ":") return null;
      i += 1;
      const hit = walk([...path, key]);
      if (hit) return hit;
      skipWs();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "}") {
        i += 1;
        return null;
      }
      return null;
    }
    return null;
  }

  function walkArray(path: string[]): { line: number; column: number } | null {
    i += 1;
    let index = 0;
    while (i < text.length) {
      skipWs();
      if (text[i] === "]") {
        i += 1;
        return null;
      }
      const hit = walk([...path, String(index)]);
      if (hit) return hit;
      index += 1;
      skipWs();
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] === "]") {
        i += 1;
        return null;
      }
      return null;
    }
    return null;
  }

  return walk([]);
}
