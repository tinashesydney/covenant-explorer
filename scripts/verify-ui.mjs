import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const images = path.join(root, "docs/images");
const base = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/";
const notice =
  "Scripture quotations taken from the (NASB®) New American Standard Bible®, Copyright © 1960, 1971, 1977, 1995, 2020 by The Lockman Foundation. Used by permission. All rights reserved. www.Lockman.org";

const errors = [];

function expect(condition, message) {
  if (!condition) errors.push(message);
}

async function main() {
  await mkdir(images, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (url.startsWith(base) && !url.includes("basemaps.cartocdn.com")) {
      errors.push(`request failed: ${url} ${request.failure()?.errorText ?? ""}`);
    }
  });

  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator("#reading").waitFor();
  const defaultReading = await page.locator("#reading").innerText();
  expect(defaultReading.trim().length > 40, "Default study did not render a passage");
  expect(await page.locator(".chapters button").count(), "Default study has no chapters");

  const solomon = new URL("#study=solomon-4-prosperity", base).href;
  await page.goto(solomon, { waitUntil: "domcontentloaded" });
  await page.locator("#reading").waitFor();
  await page.locator(".leaflet-container").waitFor();
  await page.waitForFunction(
    () => [...document.querySelectorAll(".leaflet-overlay-pane path")].some((path) => (path.getAttribute("d") || "").length > 40),
    { timeout: 8000 },
  );
  await page.waitForTimeout(400);

  const reading = await page.locator("#reading").innerText();
  expect(reading.includes("And I will bless you"), "Genesis 12 blessing line is missing");
  expect(reading.includes("Genesis 12:1"), "Opening reference is not Genesis 12");
  expect(await page.locator('[data-bridge-id="bridge-berakah-eulogia"]').count(), "berakah bridge is missing");
  expect((await page.locator(".copyright-notice").innerText()) === notice, "NASB copyright notice does not match");
  const lockman = page.locator(".copyright-notice a");
  const lockmanCount = await lockman.count();
  expect(lockmanCount === 1, "NASB notice should contain one publisher link");
  if (lockmanCount === 1) {
    expect((await lockman.getAttribute("href")) === "https://www.lockman.org/", "publisher link should open lockman.org");
    expect((await lockman.getAttribute("rel"))?.includes("noopener") === true, "publisher link should set noopener");
  }
  expect((await page.locator(".licence").innerText()).includes("MIT Licence"), "application licence line is missing");
  expect((await page.locator("body").innerText()).includes("does not cover scripture"), "scripture licence is not distinguished from MIT");
  expect((await page.locator("body").innerText()).includes("lockman-nasb"), "publisher profile is not shown");
  expect(await page.locator('[data-place-id="ophir"]').count(), "Ophir is missing from the place list");
  expect((await page.locator('[data-place-id="ophir"]').locator("xpath=ancestor::article").innerText()).includes("Named, and not pinned"), "Ophir should stay unpinned");

  await page.screenshot({ path: path.join(images, "workspace-desktop.png") });

  await page.locator('.chapters [data-topic-id="04-power-to-make-wealth"]').click();
  await page.locator('.chain [data-passage-id="deuteronomy-8-11-18"]').click();
  await page.locator('[data-bridge-id="bridge-chayil-dynamis"]').waitFor();
  const deut = await page.locator("#reading").innerText();
  expect(deut.includes("power to make wealth"), "Deuteronomy 8:18 wealth line is missing");
  const chayil = await page.locator('[data-bridge-id="bridge-chayil-dynamis"]').innerText();
  expect(chayil.toLowerCase().includes("dynamis"), "chayil bridge does not show dynamis");
  expect(chayil.includes("H2428"), "chayil bridge does not show H2428");

  await page.locator("#study-search").fill("Chullin");
  await page.locator('[data-voice-id="talmud-chullin-91a"]').waitFor();
  await page.locator('.chain [data-passage-id="genesis-32-24-25"]').waitFor();
  await page.locator("#study-search").fill("small jars");
  await page.getByText("small jars", { exact: false }).first().waitFor();
  await page.locator("#study-search").fill("fiery");
  await page.locator('[data-voice-id="voice-shekalim-fiery-half-shekel"]').waitFor();
  await page.locator("#study-search").fill("pleroo");
  await page.locator('[data-bridge-id="bridge-pleroo"]').waitFor();
  await page.locator("#study-search").fill("");
  await page.locator('.chapters [data-topic-id="01-abraham"]').click();

  await page.locator('[data-place-id="gibeon"]').click();
  await page.locator('.chain [data-passage-id="1-kings-3-5-13"]').waitFor();
  await page.locator('[data-parallel-id="josephus-antiquities-8-2"]').waitFor();
  expect((await page.locator(".status-bar").innerText()).includes("Gibeon"), "Gibeon did not become the place filter");

  await page.locator("#study-search").fill("Philippi");
  await page.locator("article.is-on [data-place-id='philippi']").waitFor();
  await page.locator('.chain [data-passage-id="philippians-4-14-19"]').waitFor();

  await page.getByRole("button", { name: "Use the dark palette" }).click();
  expect((await page.evaluate(() => document.documentElement.dataset.theme)) === "dark", "Dark palette did not apply");
  await page.getByRole("button", { name: "Use the light palette" }).click();

  await page.setViewportSize({ width: 1363, height: 936 });
  await page.locator("footer details summary").click();
  const bibliographyVisible = await page.evaluate(() => {
    const item = document.querySelector("footer details li:last-child");
    if (!(item instanceof HTMLElement)) return false;
    item.scrollIntoView({ block: "end" });
    const rect = item.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight + 1;
  });
  expect(bibliographyVisible, "the last bibliography entry cannot be scrolled into view at 1363×936");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(solomon, { waitUntil: "domcontentloaded" });
  await page.locator("#reading").waitFor();
  await page.screenshot({ path: path.join(images, "workspace-mobile.png") });
  await page.getByRole("tab", { name: /Words/ }).click();
  expect(await page.locator(".panel-words").isVisible(), "Words tab did not open");
  expect(await page.locator(".panel-scripture").isHidden(), "Scripture panel stayed open on a phone");
  await page.getByRole("tab", { name: /Map/ }).click();
  await page.locator(".leaflet-container").waitFor();
  await page.locator('[data-place-id="corinth"]').waitFor();
  await page.getByRole("tab", { name: /Rabbis/ }).click();
  expect(await page.locator(".panel-rabbis").isVisible(), "Rabbis tab did not open");
  await page.getByRole("tab", { name: /Scrolls/ }).click();
  expect(await page.locator(".panel-scrolls").isVisible(), "Scrolls tab did not open");

  await browser.close();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("UI checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
