# Data Licenses & Third-Party Attribution (covenant-explorer)

All code in this repository is licensed under the **MIT License** (see `LICENSE`).

All bundled reference data is strictly **permissive** (Public Domain, CC0, MIT, or SIL OFL). **No non-commercial (CC BY-NC) datasets** (such as STEPBible `TTESV`) are bundled in this repository.

| Asset / Dataset | License | Notes |
| --- | --- | --- |
| Canonical verse-count tables & Hebrew/MT versification offset table | MIT / Public Domain | Original reference tables compiled from public-domain English (1769 KJV) and Masoretic versification standards. |
| Bundled Sefaria offline reference snapshot (`sefaria_snapshot.json`) | CC0 / Public Domain metadata | Short reference metadata and public-domain/CC0-compatible locator indices for deterministic offline CI. Live queries link to https://www.sefaria.org. |
| Sample Scripture quotations (ASV 1901 / KJV 1769) | Public Domain | American Standard Version (1901) and King James Version (1769). |
| Natural Earth 1:10m land and inland waters, clipped to the ancient Near East (`public/geo/ane_10m_land.geojson`, `public/geo/ane_10m_waters.geojson`) | Public Domain | Land version 5.1.1 and lakes/rivers version 5.0.0 from https://www.naturalearthdata.com. The clip is about 18°E–56°E, 12°N–43°N and includes the Sea of Galilee, Dead Sea, Jordan, Nile, Euphrates, and Tigris. See `public/geo/SOURCE.txt`. |
| Bundled typography (in `open-bible-magazine-builder`) | SIL Open Font License 1.1 | Montserrat, Noto Serif, Noto Serif Hebrew, Source Serif 4 (see `THIRD_PARTY_NOTICES.md` and `fonts/licenses/`). |
