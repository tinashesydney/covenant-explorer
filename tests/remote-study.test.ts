import { expect, test, vi } from "vitest";
import { canonicalContentHash, loadRemoteStudy, MAX_STUDY_BYTES, readResponseTextCapped } from "../src/lib/osf";

const minimal = {
  osf_version: "1.0",
  id: "external-test",
  title: "External OSF Study",
  sources: [] as unknown[],
  evidence: {
    verifier: "scripture-verify",
    verifier_version: "2.0.0",
    dimensions: {
      reference_exists: "pass",
      quotation_match: "pass",
      lexical_occurrence: "pass",
      permissions_status: "pass",
      source_availability: "available",
    },
  },
  rights: { scripture_translation: "ASV", copyright_notice: "Public domain." },
  passages: [{ id: "p1", reference: "John 1:1", book: "John", text: "In the beginning was the Word." }],
  word_studies: [] as unknown[],
  rabbinic_notes: [] as unknown[],
  content_hash: "",
};

function studyText(): string {
  const payload = structuredClone(minimal);
  payload.content_hash = canonicalContentHash(payload);
  return JSON.stringify(payload);
}

test("the byte cap accepts the boundary and rejects one byte past it", async () => {
  const exact = new Uint8Array(MAX_STUDY_BYTES);
  exact.fill(0x61);
  await expect(readResponseTextCapped(new Response(exact))).resolves.toHaveLength(MAX_STUDY_BYTES);

  const over = new Uint8Array(MAX_STUDY_BYTES + 1);
  over.fill(0x61);
  await expect(readResponseTextCapped(new Response(over))).rejects.toThrow(/5 MB/);
});

test("a missing Content-Length still enforces the byte cap", async () => {
  const small = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("ש"));
      controller.enqueue(new TextEncoder().encode("לום"));
      controller.close();
    },
  });
  const smallResponse = new Response(small);
  expect(smallResponse.headers.get("content-length")).toBeNull();
  await expect(readResponseTextCapped(smallResponse)).resolves.toBe("שלום");

  let pulls = 0;
  const huge = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  const hugeResponse = new Response(huge);
  expect(hugeResponse.headers.get("content-length")).toBeNull();
  await expect(readResponseTextCapped(hugeResponse)).rejects.toThrow(/5 MB/);
  expect(pulls).toBeLessThanOrEqual(6);
});

test("a declared Content-Length over the cap does not read the body", async () => {
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(32));
    },
  });
  const response = new Response(stream, { headers: { "content-length": String(MAX_STUDY_BYTES + 1) } });
  expect(Number(response.headers.get("content-length"))).toBeGreaterThan(MAX_STUDY_BYTES);
  const body = response.body;
  expect(body).toBeTruthy();
  let reads = 0;
  const original = body!.getReader.bind(body);
  (body as { getReader: () => ReturnType<typeof original> }).getReader = () => {
    reads += 1;
    return original();
  };
  await expect(readResponseTextCapped(response)).rejects.toThrow(/5 MB/);
  expect(reads).toBe(0);
});

test("strict UTF-8 rejects an invalid byte and split characters survive the boundary", async () => {
  const bytes = new TextEncoder().encode("שלום");
  const split = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 1));
      controller.enqueue(bytes.slice(1));
      controller.close();
    },
  });
  await expect(readResponseTextCapped(new Response(split))).resolves.toBe("שלום");

  const invalid = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([0xff]));
      controller.close();
    },
  });
  await expect(readResponseTextCapped(new Response(invalid))).rejects.toThrow();
});

test("aborting during a read rejects and releases the reader", async () => {
  const controller = new AbortController();
  let cancelled = false;
  let release: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    release = resolve;
  });
  const stream = new ReadableStream<Uint8Array>({
    pull() {
      release?.();
      return new Promise(() => undefined);
    },
    cancel() {
      cancelled = true;
    },
  });
  const pending = readResponseTextCapped(new Response(stream), controller.signal);
  await started;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(cancelled).toBe(true);
});

test("remote fetches refuse redirects, omit credentials, and allow text/plain", async () => {
  const calls: RequestInit[] = [];
  vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
    calls.push(init ?? {});
    if (init?.redirect === "error") {
      throw new TypeError("Failed to fetch");
    }
    return new Response(null, { status: 302, headers: { location: "https://evil.example/study.osf.json" } });
  });
  try {
    const redirected = await loadRemoteStudy("https://example.org/study.osf.json", null, undefined, 1000);
    expect(redirected.ok).toBe(false);
    expect(calls[0]?.redirect).toBe("error");
    expect(calls[0]?.credentials).toBe("omit");
    expect(calls[0]?.referrerPolicy).toBe("no-referrer");
    if (!redirected.ok) expect(redirected.banner).toMatch(/Failed to fetch/);
  } finally {
    vi.unstubAllGlobals();
  }

  vi.stubGlobal("fetch", async () => new Response(studyText(), { headers: { "content-type": "text/plain; charset=utf-8" } }));
  try {
    const plain = await loadRemoteStudy("https://example.org/study.osf.json", null, undefined, 1000);
    expect(plain.ok).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }

  vi.stubGlobal("fetch", async () => new Response("<html></html>", { headers: { "content-type": "text/html" } }));
  try {
    const html = await loadRemoteStudy("https://example.org/study.osf.json", null, undefined, 1000);
    expect(html.ok).toBe(false);
    if (!html.ok) expect(html.banner).toMatch(/text\/plain/);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a caller abort wins over the timeout, and a timeout does not look like a caller abort", async () => {
  vi.stubGlobal(
    "fetch",
    (_input: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          const error = new Error("The operation was aborted.");
          error.name = "AbortError";
          reject(error);
          return;
        }
        signal?.addEventListener("abort", () => {
          const error = new Error("The operation was aborted.");
          error.name = "AbortError";
          reject(error);
        });
      }),
  );
  try {
    const controller = new AbortController();
    const pending = loadRemoteStudy("https://example.org/study.osf.json", null, controller.signal, 1000);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const timed = await loadRemoteStudy("https://example.org/study.osf.json", null, undefined, 20);
    expect(timed.ok).toBe(false);
    if (!timed.ok) expect(timed.banner).toMatch(/timed out/);
  } finally {
    vi.unstubAllGlobals();
  }
});
