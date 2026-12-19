# Contributing to Covenant Explorer

Covenant Explorer grows by studies. A church, a pastor, or a scholar can add a book or a topic with a JSON file and a pull request.

## What belongs in a study

Use a text you can point to. Copy Scripture from the translation you are allowed to quote, and put that translation’s copyright notice in `copyrightNotice`. Copy a Strong’s number only from the lexicon or chart in front of you. Quote or summarise a rabbinic or ancient source only from the edition you name, and link the page a reader can open.

If a site is unidentified, leave the place unpinned. Do not invent a coordinate.

Interface copy in `src/copy.ts`, and the prose you write in a study summary, uses Australian English (`colour`, `honour`) and spaced en dashes (` – `). A biblical quotation keeps the spelling of its translation. NASB 2020 stays in American spelling.

## Add the file

1. Start from [`data/examples/minimal.osf.json`](data/examples/minimal.osf.json). Save the new file as `data/studies/<study-id>.osf.json`. The example file is not loaded by the app.
2. Follow [`data/schema/osf-v1.schema.json`](data/schema/osf-v1.schema.json). Ids are lowercase words separated by hyphens. The file must carry `$schema`.
3. When a passage lists a word bridge, a rabbinic voice, a parallel, or a place, that item’s `passageIds` must include the passage. The validator rejects a one-way link.
4. Rabbinic links use `https://www.sefaria.org/...`.
5. Run the checks:

```bash
npm install
npm run validate-data
npm test
npm run dev
```

Read the new study in the browser. Search for a word, a tractate, and a place, and confirm each layer still agrees with the passage on screen.

## Pull requests

Use a branch, describe the source of any new quotation, and include the validation output you ran. A review will look for invented verses, unsourced Strong’s numbers, and missing copyright notices.

The flagship study can be rebuilt with `python scripts/compile-flagship.py path/to/the-edition.md`. That script is an audit trail for Solomon Series, Study 4. A new study does not need it.

## Conduct

Be precise about sources, and be generous to the next reader. This is a study tool. It is free software under the [MIT licence](LICENSE). Scripture remains under its own licence.
