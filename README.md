# Covenant Explorer

**Open Biblical & Second Temple Workspace**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![OSF v1](https://img.shields.io/badge/format-OSF%20v1-1b5e4a.svg)](data/schema/osf-v1.schema.json)
[![Powered by Netlify](https://img.shields.io/badge/deploy-Netlify-00C7B7.svg)](https://www.netlify.com)

**A free, open-source biblical study workspace for pastors, Bible students, and scholars.** Read covenant passages beside typed Septuagint word bridges, rabbinic voices, Second Temple parallels, and an ancient-to-modern map of the ancient Near East.

This repository is a Scripture and Second Temple study app. It is not a Kaspa blockchain explorer.

## Ecosystem (3-Repo Suite)

| Repository | Role |
| --- | --- |
| **[scripture-verify](https://github.com/tinashesydney/scripture-verify)** | Core citation & publisher-rights linter and OSF v1 JSON Schema home |
| **[open-bible-magazine-builder](https://github.com/tinashesydney/open-bible-magazine-builder)** | Compiles Markdown studies into print-ready A4 PDFs and exports OSF v1 JSON |
| **[covenant-explorer](https://github.com/tinashesydney/covenant-explorer)** (this repo) | Interactive OSF v1 study explorer with multi-study switching, URL loader, and drag-and-drop |

## What's New in v3.0.0

- **Share links keep their source.** An embedded study still carries its `#osf-gz=` payload after you open another study and come back. A remote study keeps its `https` URL and `sha256` pin. A link that names both is refused.
- **Offline conformance.** The scripture-verify OSF v1 kit is checked in. Tests do not clone that repository. Refresh it on purpose with `npm run sync:conformance -- <commit>`.
- **Omit empty optional URLs.** `source_url: ""` is invalid OSF v1. Leave the property out. The workspace links `https` URLs only, including the Lockman notice at [www.Lockman.org](https://www.lockman.org/). `javascript:`, `data:`, and `file:` stay plain text.
- **One id namespace.** SV604 rejects a repeated id anywhere in the document, including the study id. SV603 still requires a reference to name an id in its own collection.
- **Portable numbers and hashes.** A content hash may be 64 hex characters with or without a `sha256:` prefix. Integral values outside ±(2^53 − 1), including exponent forms such as `1e20`, are rejected. Object keys sort by UTF-16 code units. One leading BOM is ignored; a second is not.
- **The Sources list scrolls.** On a desktop window, opening Sources lets the page move so the last bibliography entry can be read. The reading panes keep a 24rem floor.
- **Check everything.** `npm run verify:all` validates data, typechecks, tests, and builds.

The application licence is MIT. It does not cover scripture quotations. NASB text in the flagship study is used by permission of The Lockman Foundation. See [DATA-LICENSE.md](DATA-LICENSE.md).

## What's New in v2.5

- **Semantic checks before a study opens.** Duplicate ids in a collection (SV604) and references that point at the wrong collection (SV603) are rejected, with every JSON pointer, before passages can collapse. Passages that truly have no topic still open under Unassigned. Integers outside ±(2^53 − 1) are rejected (SV605). Text that is not Unicode NFC is warned about and still opens.
- **Share links that survive a reload.** A study whose content hash is missing or was not recomputed after an edit cannot be shared. Passage, search, and the active layer stay in a stable URL, including a gzip study carried in `#osf-gz=`. Copying the link is announced, and Escape returns focus to the button that opened the menu.
- **One passage search per query.** Changing layer reuses the passage pool. Compact screens use a real tab list; desktop panes stay regions. Nested JSON deeper than 32 levels, and gzip that expands past 5 MB, are refused before the page freezes.
- **Author diagnostics.** Validation rows explain the failure in plain language, show the offending line, and copy a `scripture-verify osf validate FILE --verify-hash` command. GitHub Actions are pinned to commit SHAs.

## What's New in v2.4.1

- **Valid OSF files open in the production build.** The compiled validator counts Unicode code points with an inlined ESM helper, so loading a study no longer crashes the browser bundle on `minLength`.
- **The desktop reading area keeps its height.** At every width from 1100px up, an error banner and the validation check leave the workspace at least 24rem tall and the page can scroll.

## What's New in v2.4

- **The desktop workspace keeps its height.** The error banner and validation check no longer collapse the reading panes. Validation stays in a bounded, scrollable panel.
- **Topic-less studies open on their passages.** Passages without a topic land in Unassigned, including when a real topic already uses that id, and the imported JSON is left unchanged.
- **Enforced Content Security Policy.** The OSF schema is compiled ahead of the build, inline styles are gone, and Netlify sends an enforced policy with no unsafe inline script or style.
- **The latest study load wins.** A newer choice aborts the fetch it replaces. Remote reads refuse redirects, omit credentials, time out, and stop at 5 MB of strict UTF-8.
- **Faster search and a quieter phone.** Search is indexed per study. The map's coastline files load on a desktop layout, or after the map is opened on a phone.
- **Clearer checks and citations.** Validation locates the rows it shows. Local files explain that the OSF file is what to share. Hebrew, Aramaic, and Greek are tagged, and focus rings meet the contrast bar.

## What's New in v2.3

- **Imports fail closed.** A non-OSF file, including `package.json`, no longer blanks the workspace. One loader validates the document and reports JSON Pointer, line, and column before any state is committed. An error boundary can reload the built-in studies.
- **RFC 8785 content hashes.** TypeScript and a JCS implementation agree on SHA-256 for the bundled studies and for the edge-case numbers and keys. A `sha256` pin on a study link is checked, and the badge says self-consistent or pin verified.
- **Smaller entry.** Built-in studies load on demand. The Netlify Vite plugin is gone, and `npm audit` at moderate or above is clean.
- **Export & Cite.** Download the OSF file, copy a shareable link, or cite it as CSL-JSON, BibTeX, or Markdown.

## What's New in v2.2

- **Honest integrity and evidence.** OSF imports are checked against the OSF v1 schema and the canonical SHA-256 `content_hash`. The footer shows Integrity (self-consistent, pin verified, or unverified) separately from each evidence dimension. A study is not labelled verified when evidence is missing, `not_checked`, or failed.
- **The selection survives a reload.** The active study and passage stay in the URL, so Davidic Covenant → Luke 1:32-33 is still there after a refresh. Skip to the passage moves focus without changing the passage. A newer `?study=` fetch cancels the one it replaces.
- **Word studies and the book filter.** Direct word-study links stay on the passage; other links from the same chapter sit under “Elsewhere in this chapter”. The book menu matches `passage.book` exactly, so Galatians does not return Genesis.
- **Hebrew and Greek.** Original-language lemmas are isolated for bidirectional text, and search ignores Hebrew niqqud, cantillation, and Greek combining marks.

## What's New in v2.1

- **Ancient Near East map at 1:10m.** Natural Earth land clipped to the eastern Mediterranean and the ancient Near East replaces the 1:110m coastline, which left out the inland seas.
- **Inland biblical waters.** The Sea of Galilee, the Dead Sea, the Jordan, the Nile, the Euphrates, and the Tigris are drawn from Natural Earth 1:10m lakes and rivers.
- **Clearer name.** The app is subtitled Open Biblical & Second Temple Workspace in the page title, the header, and this readme.

## What's New in v2.0

- **Native OSF v1 JSON Support:** All 4 built-in studies (*The Abrahamic Covenant*, *The Davidic Covenant*, *The New Covenant in Jeremiah 31 & Hebrews 8*, and *Solomon's Covenant Prosperity*) conform to OSF v1 with verified SHA-256 `content_hash` digests.
- **Load Any Study:** Pass `?study=https://example.org/my-study.osf.json` in the URL (strict HTTPS-only security) or drag and drop any local `.osf.json` file onto the workspace.
- **Typed Word-Bridge Relationships:** Every word bridge displays its semantic relationship badge (`lexical_root`, `canonical_allusion`, `thematic_echo`, `exact_quotation`, `textual_variant`, `editorial_interpretation`).
- **Netlify Open Source Ready:** Includes `netlify.toml` and required Netlify attribution in the footer.

## Quickstart

```bash
npm install
npm run validate-data
npm test
npm run build
npm run dev
```

## License

MIT License — see [LICENSE](LICENSE) and [DATA-LICENSE.md](DATA-LICENSE.md).
