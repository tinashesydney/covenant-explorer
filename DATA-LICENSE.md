# Data Licenses & Third-Party Attribution (covenant-explorer)

The application source is licensed under the **MIT License** (see `LICENSE`). That licence covers the software and the study notes and structure, except where a study says otherwise. It does **not** cover scripture quotations.

No non-commercial (CC BY-NC) dataset, including STEPBible `TTESV`, is bundled here.

| Asset / Dataset | License | Notes |
| --- | --- | --- |
| Sample scripture in the Abrahamic, Davidic, and New Covenant studies | Public Domain | American Standard Version (1901). Study notes and structure are MIT. |
| Scripture quotations in Solomon Series, Study 4 (`data/studies/solomon-4-prosperity.json`) | Used by permission | New American Standard Bible® (NASB®) 2020, Copyright © 1960, 1971, 1977, 1995, 2020 by [The Lockman Foundation](https://www.lockman.org/). Used by permission. All rights reserved. www.Lockman.org. These quotations are not MIT and are not public domain. The study notes and structure around them are MIT. Publisher profile: `lockman-nasb`. |
| Natural Earth 1:10m land and inland waters, clipped to the ancient Near East (`public/geo/ane_10m_land.geojson`, `public/geo/ane_10m_waters.geojson`) | Public Domain | Land version 5.1.1 and lakes/rivers version 5.0.0 from https://www.naturalearthdata.com. The clip is about 18°E–56°E, 12°N–43°N and includes the Sea of Galilee, Dead Sea, Jordan, Nile, Euphrates, and Tigris. See `public/geo/SOURCE.txt`. |
| UI fonts (`@fontsource/source-sans-3`, `@fontsource/source-serif-4`, `@fontsource/noto-serif-hebrew`) | SIL Open Font License 1.1 | Shipped with this app for the interface and Hebrew text. |

Optional OSF URL fields (`source_url` and the other URI properties) are omitted when there is no URL. An empty string is not a valid OSF v1 URL, and this app does not rewrite one into an omission, because that would change the content hash.
