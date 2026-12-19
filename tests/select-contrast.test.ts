import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function declarationsFor(selector: string) {
  const bodies: string[] = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(ruleRe)) {
    const selectors = match[1].split(",").map((part) => part.trim());
    if (selectors.includes(selector)) bodies.push(match[2]);
  }
  return bodies.join("\n");
}

function declared(selector: string, property: string) {
  const body = declarationsFor(selector);
  const re = new RegExp(`(?:^|[;\\n])\\s*${property}\\s*:\\s*([^;]+)`, "g");
  let value: string | undefined;
  for (const match of body.matchAll(re)) value = match[1].trim();
  return value;
}

function channel(hex: string, index: number) {
  const value = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function contrast(foreground: string, background: string) {
  const luminance = (hex: string) =>
    0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

const ink = "#1c1914";
const parchment = "#fbf6e9";
const darkParchment = "#f6f0e2";

test("header study and book selects pin readable colors on the control and its options", () => {
  for (const selector of [".study-pick select", ".book-pick select"]) {
    expect(declared(selector, "background-color")).toBe("var(--cream)");
    expect(declared(selector, "color")).toBe(ink);
    expect(declared(selector, "color-scheme")).toBe("light");
  }

  for (const selector of [".study-pick select option", ".book-pick select option"]) {
    expect(declared(selector, "background-color")).toBe(parchment);
    expect(declared(selector, "color")).toBe(ink);
    expect(declared(selector, "color-scheme")).toBe("light");
  }

  expect(css).toMatch(/--cream:\s*#fbf6e9/);
  expect(css).toMatch(/--cream:\s*#f6f0e2/);
  expect(contrast(ink, parchment)).toBeGreaterThanOrEqual(7);
  expect(contrast(ink, darkParchment)).toBeGreaterThanOrEqual(7);
});
