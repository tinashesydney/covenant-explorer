import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { canonicalContentHash, canonicalize } from "../src/lib/osf";
import { sha256Hex } from "../src/lib/sha256";

const vectors: Array<{ name: string; value: unknown; canonical: string; sha256: string }> = [
  {
    name: "32.0",
    value: 32,
    canonical: "32",
    sha256: "e29c9c180c6279b0b02abd6a1801c7c04082cf486ec027aa13515e4f3884bb6b",
  },
  {
    name: "-0.0",
    value: -0,
    canonical: "0",
    sha256: "5feceb66ffc86f38d952786c6d696c79c2dbc239dd4e91b46729d73a27fb57e9",
  },
  {
    name: "1e-7",
    value: 1e-7,
    canonical: "1e-7",
    sha256: "5b33e02f2c5103a05d32f6ba9cb058294452bfbf393967f68bb30c1bdcbbab22",
  },
  {
    name: "max safe integer",
    value: 9007199254740991,
    canonical: "9007199254740991",
    sha256: "f40b423c2dd95ff2b2f027e22208f438cf7242862e5e746860e697308c9add26",
  },
  {
    name: "numeric-like keys",
    value: { "10": "a", "2": "b", "1": "c" },
    canonical: '{"1":"c","10":"a","2":"b"}',
    sha256: "d388910ec5cf84bc7cc522b20042057db536b6cd28badf6cc85b5799064b0c32",
  },
  {
    name: "astral keys",
    value: { a: 1, "\u{1F3B5}": 2, "\uFFFD": 3 },
    canonical: '{"a":1,"\u{1F3B5}":2,"\uFFFD":3}',
    sha256: "1454000269a7778035b87c89e34ffa31ced49a7a55c3ef0178b37227fb4f3bf8",
  },
  {
    name: "mixed edge cases",
    value: { "2": 9007199254740991, "10": -0, "\uFFFD": 1e-7, "\u{1F3B5}": 32 },
    canonical: '{"10":0,"2":9007199254740991,"\u{1F3B5}":32,"\uFFFD":1e-7}',
    sha256: "ffb333049e67121a2fa7c67ce708ef054be51086d1bab78cfafb8ad2d8db9104",
  },
];

/**
 * Digests of the bundled studies under RFC 8785, with content_hash and evidence removed.
 * These literals are the hashes already published on the study files. They are not
 * produced by calling canonicalize inside the expectation.
 */
const bundledDigests: Record<string, string> = {
  "abrahamic-covenant.osf.json": "31972caa5203b3547186f16eaf9fbca13f66e6837cfd2be7febfbc43a4886ffb",
  "davidic-covenant.osf.json": "efcdbae5b69b9edeb5cb3d68488d78ceda0922aa90df7888c5610f9afa8688f1",
  "new-covenant-jeremiah-hebrews.osf.json": "66a54b4689a83bb9362837a31b0192bd8689dd82ebee19d0aa1ce722c024b054",
  "solomon-4-prosperity.json": "6b990c9aef70cb61286e50bb13b2133611ed1ea1467a707cf0c65df4b9dd840f",
};

test("RFC 8785 vectors match hardcoded canonical JSON and SHA-256 digests", () => {
  for (const vector of vectors) {
    const canonical = canonicalize(vector.value);
    expect(canonical, vector.name).toBe(vector.canonical);
    expect(sha256Hex(vector.canonical), vector.name).toBe(vector.sha256);
    expect(sha256Hex(canonical), vector.name).toBe(vector.sha256);
  }
});

test("RFC 8785 rejects non-finite numbers, unsafe integers, and lone surrogates", () => {
  expect(() => canonicalize(Number.NaN)).toThrow(/non-finite/);
  expect(() => canonicalize({ n: Number.POSITIVE_INFINITY })).toThrow(/non-finite/);
  expect(() => canonicalize(1e16)).toThrow(/unsafe integer/);
  expect(() => canonicalize(Number.MAX_SAFE_INTEGER + 1)).toThrow(/unsafe integer/);
  expect(() => canonicalize("\uD800")).toThrow(/lone surrogate/);
  expect(() => canonicalize({ "\uDFFF": 1 })).toThrow(/lone surrogate/);
});

test("a top-level __proto__ key is included in the content hash", () => {
  const withProto = JSON.parse('{"__proto__":{"admin":true},"id":"x","osf_version":"1.0"}') as Record<string, unknown>;
  const plain = JSON.parse('{"id":"x","osf_version":"1.0"}') as Record<string, unknown>;
  expect(Object.hasOwn(withProto, "__proto__")).toBe(true);
  expect(canonicalContentHash(withProto)).not.toBe(canonicalContentHash(plain));
});

test("bundled studies match hardcoded RFC 8785 content hashes", () => {
  const dir = new URL("../data/studies/", import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
  expect(files.sort()).toEqual(Object.keys(bundledDigests).sort());
  for (const name of files) {
    const raw = JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { content_hash?: string };
    expect(raw.content_hash, name).toBe(`sha256:${bundledDigests[name]}`);
    expect(canonicalContentHash(raw), name).toBe(`sha256:${bundledDigests[name]}`);
  }
});
