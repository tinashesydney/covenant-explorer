import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { nextRovingIndex, scriptAttributes } from "../src/lib/script";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("language tags and roving keys follow the reading direction", () => {
  expect(scriptAttributes("hebrew")).toEqual({ lang: "he", dir: "rtl" });
  expect(scriptAttributes("aramaic")).toEqual({ lang: "arc", dir: "rtl" });
  expect(scriptAttributes("septuagint")).toEqual({ lang: "grc", dir: "ltr" });
  expect(scriptAttributes("new-testament")).toEqual({ lang: "grc", dir: "ltr" });
  expect(nextRovingIndex(0, "ArrowRight", 5)).toBe(1);
  expect(nextRovingIndex(0, "ArrowLeft", 5)).toBe(4);
  expect(nextRovingIndex(3, "Home", 5)).toBe(0);
  expect(nextRovingIndex(1, "End", 5)).toBe(4);
  expect(nextRovingIndex(1, "Enter", 5)).toBeNull();
});

test("the desktop shell is a flex column and the CSP is enforced", () => {
  const css = read("../src/styles.css");
  expect(css).toMatch(/display:\s*flex;\s*flex-direction:\s*column;\s*height:\s*100dvh;\s*overflow:\s*hidden/);
  expect(css).toMatch(/\.app-shell:has\(\.load-banner\)/);
  expect(css).toMatch(/\.app-shell:has\(\.validation-panel\)/);
  expect(css).toMatch(/min-height:\s*24rem/);
  expect(css).not.toMatch(/@media\s*\([^)]*max-height:\s*760px/);
  expect(css).toContain("max-height: min(14rem, 30vh)");
  expect(css).toContain("--focus-ring: #6f5410");
  expect(css).toContain("--focus-ring: #f0d78c");
  expect(css).toContain("outline: 3px solid var(--focus-ring)");
  expect(css).toContain("outline-offset: 3px");
  expect(css).toContain("#b7e4c7");
  expect(css).toContain("#ffb4b4");
  expect(css).toContain("#f6c270");

  const netlify = read("../netlify.toml");
  expect(netlify).toContain(
    "Content-Security-Policy = \"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\"",
  );
  expect(netlify).not.toContain("Content-Security-Policy-Report-Only");

  const header = read("../src/components/Header.tsx");
  expect(header).not.toContain("style={{");
  expect(header).toContain("file-input");
  const app = read("../src/App.tsx");
  expect(app).toContain("useDeferredValue");
  expect(app).toContain("createStudyLoadController");
  expect(app).toContain("mapMounted");
  const menu = read("../src/components/ExportCiteMenu.tsx");
  expect(menu).not.toContain('role="menu"');
  expect(menu).toContain('role="status"');
  const map = read("../src/components/MapPanel.tsx");
  expect(map).toContain("animate: false");
});
