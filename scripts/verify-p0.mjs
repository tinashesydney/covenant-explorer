import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

async function canonicalContentHash(study) {
  const server = await createServer({
    configFile: path.join(root, "vite.config.ts"),
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });
  try {
    const mod = await server.ssrLoadModule("/src/lib/osf.ts");
    return mod.canonicalContentHash(study);
  } finally {
    await server.close();
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/";
const john = "In the beginning was the Word, and the Word was with God, and the Word was God.";
const errors = [];

function expect(condition, message) {
  if (!condition) errors.push(message);
}

async function topiclessStudy() {
  const study = JSON.parse(readFileSync(path.join(root, "data/examples/minimal.osf.json"), "utf8"));
  study.id = "topicless-john";
  study.title = "Topic-less John";
  study.subtitle = "One passage and an empty topic list";
  study.topics = [];
  study.passages = [
    {
      id: "jn-1-1",
      reference: "John 1:1",
      book: "John",
      text: john,
    },
  ];
  delete study.content_hash;
  study.content_hash = await canonicalContentHash(study);
  return study;
}

async function dropStudy(page, filename, study) {
  const payload = JSON.stringify(study);
  await page.evaluate(
    ({ name, text }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], name, { type: "application/json" }));
      const target = document.querySelector(".app-shell");
      for (const type of ["dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }
    },
    { name: filename, text: payload },
  );
}

async function expectJohnUnderUnassigned(page, label) {
  await page.locator("#reading").getByText(john).waitFor({ timeout: 8000 });
  await page.locator('.chapters button:has-text("Unassigned")').waitFor({ timeout: 8000 });
  const reading = await page.locator("#reading").innerText();
  const chapters = await page.locator(".chapters").innerText();
  expect(reading.includes("John 1:1"), `${label}: John 1:1 reference is missing`);
  expect(reading.includes(john), `${label}: John 1:1 text is missing`);
  expect(chapters.includes("Unassigned"), `${label}: passage did not render under Unassigned`);
  expect((await page.locator(".load-banner.is-error").count()) === 0, `${label}: error banner is visible`);
  expect((await page.locator(".validation-panel").count()) === 0, `${label}: validation panel opened for a valid study`);
}

async function expectWorkspaceFloor(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.locator("input.file-input").setInputFiles({
    name: "not-osf.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"hello":"world"}'),
  });
  await page.locator(".load-banner.is-error").waitFor({ timeout: 8000 });
  await page.locator(".validation-panel").waitFor({ timeout: 8000 });
  await page.locator("h2", { hasText: "Validation check" }).waitFor();

  const metrics = await page.evaluate(() => {
    const workspace = document.querySelector(".workspace");
    const shell = document.querySelector(".app-shell");
    const rect = workspace.getBoundingClientRect();
    const shellStyle = getComputedStyle(shell);
    return {
      height: rect.height,
      overflowY: shellStyle.overflowY,
    };
  });
  expect(metrics.height >= 300, `${width}×${height}: .workspace height ${metrics.height}px is below 300`);
  expect(metrics.overflowY === "visible", `${width}×${height}: .app-shell overflow-y is ${metrics.overflowY}`);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const reachable = await page.evaluate(() => {
    const rect = document.querySelector(".workspace").getBoundingClientRect();
    return rect.height >= 300 && rect.bottom <= window.innerHeight + 2;
  });
  expect(reachable, `${width}×${height}: .workspace is clipped and cannot be scrolled into view`);
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator("#reading").waitFor();

  const minimal = JSON.parse(readFileSync(path.join(root, "data/examples/minimal.osf.json"), "utf8"));
  await dropStudy(page, "minimal.osf.json", minimal);
  await expectJohnUnderUnassigned(page, "minimal.osf.json");

  await dropStudy(page, "topicless.osf.json", await topiclessStudy());
  await expectJohnUnderUnassigned(page, "topic-less study");
  expect((await page.locator(".subtitle").innerText()).includes("One passage and an empty topic list"), "topic-less study did not load");

  await expectWorkspaceFloor(page, 1280, 800);
  await expectWorkspaceFloor(page, 1280, 600);

  await browser.close();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("P0 production checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
