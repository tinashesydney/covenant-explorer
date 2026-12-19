import { expect, test, vi } from "vitest";
import { REVOKE_OBJECT_URL_DELAY_MS } from "../src/components/ExportCiteMenu";
import { httpsOutboundUrl } from "../src/components/OutboundLink";
import { rabbinicLinkLabel } from "../src/components/VoicePanel";
import { copy } from "../src/copy";
import {
  createTrailingScheduler,
  LOCATION_REPLACE_DELAY_MS,
  readLocalStorage,
  replaceLocationHref,
  writeLocalStorage,
} from "../src/lib/safe-browser";

test("outbound links are anchors only for https URLs", () => {
  expect(httpsOutboundUrl("https://www.sefaria.org/Genesis.1")?.hostname).toBe("www.sefaria.org");
  expect(httpsOutboundUrl("https://example.org/note")?.protocol).toBe("https:");
  expect(httpsOutboundUrl("file:///tmp/study.osf.json")).toBeNull();
  expect(httpsOutboundUrl("data:text/html,hi")).toBeNull();
  expect(httpsOutboundUrl("ms-settings:privacy")).toBeNull();
  expect(httpsOutboundUrl("http://example.org/study")).toBeNull();
  expect(httpsOutboundUrl("javascript:alert(1)")).toBeNull();
  expect(httpsOutboundUrl("")).toBeNull();
  expect(httpsOutboundUrl("/relative")).toBeNull();
});

test("rabbinic links say Open source unless the host is Sefaria", () => {
  expect(rabbinicLinkLabel("https://www.sefaria.org/Berakhot.2a")).toBe(copy.openSefaria);
  expect(rabbinicLinkLabel("https://sefaria.org/Berakhot.2a")).toBe(copy.openSefaria);
  expect(rabbinicLinkLabel("https://sefaria.org.evil.example/Berakhot.2a")).toBe(copy.openClaimedSource);
  expect(rabbinicLinkLabel("https://example.org/note")).toBe("Open source");
  expect(rabbinicLinkLabel("file:///tmp/note.html")).toBe("Open source");
  expect(rabbinicLinkLabel("")).toBe("Open source");
});

test("blocked storage and replaceState do not throw, and history writes are debounced", () => {
  vi.stubGlobal("window", {
    localStorage: {
      getItem() {
        throw new Error("storage blocked");
      },
      setItem() {
        throw new Error("storage blocked");
      },
    },
    location: { pathname: "/", search: "", hash: "" },
    history: {
      replaceState() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  try {
    expect(readLocalStorage("covenant-explorer-theme")).toBeNull();
    expect(() => writeLocalStorage("covenant-explorer-theme", "dark")).not.toThrow();
    expect(() => replaceLocationHref("/#passage=a")).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }

  vi.useFakeTimers();
  const calls: string[] = [];
  const scheduler = createTrailingScheduler(LOCATION_REPLACE_DELAY_MS, (href) => calls.push(href));
  scheduler.schedule("/#a");
  scheduler.schedule("/#b");
  scheduler.schedule("/#c");
  vi.advanceTimersByTime(LOCATION_REPLACE_DELAY_MS - 1);
  expect(calls).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(calls).toEqual(["/#c"]);
  expect(LOCATION_REPLACE_DELAY_MS).toBe(300);
  vi.useRealTimers();
});

test("a downloaded OSF blob is revoked after one second", () => {
  expect(REVOKE_OBJECT_URL_DELAY_MS).toBe(1000);
});
