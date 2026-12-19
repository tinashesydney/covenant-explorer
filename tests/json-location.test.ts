import { expect, test } from "vitest";
import { locatePointer, locatePointers } from "../src/lib/json-location";

const text = `{
  "passages": [
    { "id": "jn-1-1", "text": "In the beginning" }
  ]
}`;

test("JSON pointers resolve to line and column in the source text", () => {
  expect(locatePointer(text, "")).toEqual({ line: 1, column: 1 });
  const textPointer = locatePointer(text, "/passages/0/text");
  expect(textPointer?.line).toBe(3);
  expect(text.slice(0, (textPointer?.column ?? 1) - 1).endsWith("")).toBe(true);
  const line = text.split("\n")[2];
  expect(line.slice((textPointer?.column ?? 1) - 1).startsWith('"In the beginning"')).toBe(true);
});

test("several pointers are located in one pass", () => {
  const located = locatePointers(text, ["/passages/0/id", "/passages/0/text", "/missing"]);
  expect(located.get("/passages/0/id")).toEqual(locatePointer(text, "/passages/0/id"));
  expect(located.get("/passages/0/text")).toEqual(locatePointer(text, "/passages/0/text"));
  expect(located.get("/missing")).toBeNull();
});
