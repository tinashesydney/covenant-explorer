# Changelog

## 3.0.0 — 2026-12-19

Release polish for the public OSF v1 workspace. The document format stays OSF v1.

- Share links keep the embedded gzip payload and the remote study URL and pin when a study is left and opened again. A link that names both sources is refused. A `#study=` change also loads a bundled study that is not in memory yet.
- The OSF v1 conformance kit is vendored under `tests/fixtures/osf-conformance/` with a checksum manifest. `npm test` does not clone `scripture-verify`.
- Optional URL fields must be omitted when they have no value. An empty string is rejected, with a hint to omit the property. `javascript:`, `data:`, and `file:` values are not turned into links. Only `https` is linked, including `www.Lockman.org` in the NASB notice.
- Content hashes accept the schema's bare 64-hex form and the `sha256:` form. The app still writes the prefixed form and does not rewrite imported bytes to compare them.
- SV604 treats every id, including the study id, as one namespace. SV603 still checks each reference against its own collection.
- Integral numbers outside ±(2^53 − 1) are rejected in every spelling the verifier rejects, including `1e20`, `1e400`, and `9007199254740992.0`. RFC 8785 key order follows UTF-16 code units. Exactly one leading BOM is ignored.
- Validation locates at most 50 findings, nested duplicate keys keep their full pointer, and the copied check command quotes the real filename.
- Passage, word, voice, parallel, and place links are filled in both directions in memory. The OSF file is not rewritten.
- Remote study fetches refuse redirects, including an opaque browser redirect.
- The flagship compiler refuses to overwrite `data/studies` with legacy JSON. Bundled studies must be OSF v1.
- The desktop page scrolls when Sources is expanded, and the reading workspace keeps a 24rem floor.
- `npm audit` reports no vulnerabilities for the locked Vite 8.4.4, Vitest 5.1.2, and fast-uri 3.1.9 tree. GitHub Actions `setup-node` is pinned to v7.2.0.

## 2.5.0

Semantic SV603, SV604, and SV605 checks, share-link rules, and author diagnostics.

## 2.4.1

Production validator fix for Unicode length checks, and a stable desktop reading area.
