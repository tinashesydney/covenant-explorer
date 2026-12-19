#!/usr/bin/env python3
"""Compile the verified Flagship Edition into data/studies/solomon-4-prosperity.json.

The markdown source is the December 2026 Flagship Edition. Scripture text is copied
from the NASB 2020 blocks in that file. Lexical numbers are copied from that file's
word cards and its Hebrew-to-Greek chart. Rabbinic summaries in the edition are
copied from its source boxes. A short list of further primary texts named for this
app were checked on Sefaria on 19 December 2026 and are marked in EXTRA_VOICES.

This script is a compiler, not a commentary. It does not invent verses or numbers.
Pass the flagship markdown path as the first argument, or set FLAGSHIP_SOURCE.
It writes a legacy staging file and refuses to overwrite data/studies.
A new study does not need this script. Add an OSF v1 JSON file under data/studies instead.
"""

from __future__ import annotations

import html
import json
import os
import re
import sys
from pathlib import Path

DEFAULT_SOURCE = Path(
    os.environ.get(
        "FLAGSHIP_SOURCE",
        "/home/ubuntu/.cursor/projects/agent/uploads/2026-12-solomon-4-prosperity-flagship_8c3c.md",
    )
)
SOURCE = DEFAULT_SOURCE
REPO = Path(__file__).resolve().parents[1]
CANONICAL_STUDIES = REPO / "data" / "studies"
STAGING = REPO / "scripts" / "staging" / "solomon-4-prosperity.legacy.json"

COPYRIGHT = (
    "Scripture quotations taken from the (NASB®) New American Standard Bible®, "
    "Copyright © 1960, 1971, 1977, 1995, 2020 by The Lockman Foundation. "
    "Used by permission. All rights reserved. www.Lockman.org"
)

TOPIC_IDS = {
    "01": "01-abraham",
    "02": "02-isaac-jacob",
    "03": "03-blessing-on-us",
    "04": "04-power-to-make-wealth",
    "05": "05-delights-in-prosperity",
    "06": "06-solomon",
    "07": "07-small-jars",
    "08": "08-abundant-life",
    "09": "09-sowing-and-reaping",
    "10": "10-his-riches",
}

TOPIC_THEMES = {
    "01": ["blessing", "covenant", "abraham"],
    "02": ["blessing", "isaac", "jacob", "inheritance"],
    "03": ["blessing", "new-covenant", "seed", "heir"],
    "04": ["wealth", "covenant", "deuteronomy", "land"],
    "05": ["delight", "wisdom", "psalms", "giving"],
    "06": ["solomon", "abundance", "wisdom"],
    "07": ["stewardship", "jacob", "wealth"],
    "08": ["abundant-life", "gospel", "jesus"],
    "09": ["giving", "sowing", "grace"],
    "10": ["supply", "purpose", "paul"],
}

SINGLE_CHAPTER = {"Obadiah", "Philemon", "2 John", "3 John", "Jude"}
BOOK_RE = re.compile(r"^((?:[1-3]\s)?[A-Z][a-z]+(?:\s[A-Z][a-z]+)*)\s+(.+)$")

TEACHER_MARKERS = (
    "Oyedepo",
    "Hagin",
    "Copeland",
    "Thompson",
    "Kenyon",
    "Duplantis",
    "Oyakhilome",
    "Müller",
    "Mueller",
    "Pastor Chris",
    "Rhapsody",
)


def unescape(value: str) -> str:
    value = html.unescape(value)
    value = value.replace("\u00a0", " ")
    return value.strip()


def html_to_text(fragment: str) -> str:
    fragment = re.sub(
        r'<div class="(?:faith|fig|rabbi|words|take|infographic)"[\s\S]*?</div>',
        " ",
        fragment,
    )
    fragment = re.sub(r"<br\s*/?>", "\n", fragment)
    fragment = re.sub(r"</p>", "\n", fragment)
    fragment = re.sub(r"<[^>]+>", " ", fragment)
    fragment = unescape(fragment)
    fragment = fragment.replace("*", "")
    fragment = re.sub(r"[ \t]+", " ", fragment)
    fragment = re.sub(r"\n\s*", "\n", fragment)
    return fragment.strip()


def lead_from(gap: str) -> str:
    text = html_to_text(gap)
    text = re.sub(r"^###\s+.*$", "", text, flags=re.M).strip()
    paragraphs = [p.strip() for p in re.split(r"\n+", text) if p.strip()]
    # Drop bare headings that survived and very short leftovers.
    paragraphs = [p for p in paragraphs if len(p) > 40 and not p.startswith("###")]
    if not paragraphs:
        return ""
    lead = paragraphs[-1]
    if any(marker in lead for marker in TEACHER_MARKERS):
        return ""
    if len(lead) > 520:
        cut = lead[:520]
        stop = max(cut.rfind(". "), cut.rfind(".”"), cut.rfind(".'"))
        lead = (cut[: stop + 1] if stop > 240 else cut).strip()
    return lead


def verse_body(body: str) -> str:
    lines: list[str] = []
    for raw in body.splitlines():
        line = raw.strip()
        if line.startswith(">"):
            line = line[1:].strip()
        if not line:
            continue
        lines.append(unescape(line))
    return "\n".join(lines)


def parse_endpoint(token: str) -> set[int]:
    token = token.strip().replace("–", "-").replace("—", "-")
    if not token:
        return set()
    if "-" in token:
        start, end = token.split("-", 1)
        return set(range(int(start), int(end) + 1))
    return {int(token)}


def parse_reference(reference: str) -> dict | None:
    clean = reference.split("·")[0].strip().replace("–", "-").replace("—", "-")
    match = BOOK_RE.match(clean)
    if not match:
        return None
    book, rest = match.group(1), match.group(2).strip()
    if book in SINGLE_CHAPTER or ":" not in rest:
        if ":" not in rest and re.fullmatch(r"\d+", rest):
            return {"book": book, "chapter": int(rest), "verses": None, "raw": clean}
        verses: set[int] = set()
        for part in rest.split(","):
            verses |= parse_endpoint(part)
        return {"book": book, "chapter": 1, "verses": verses, "raw": clean}
    chapter_text, verse_text = rest.split(":", 1)
    verses = set()
    for part in verse_text.split(","):
        verses |= parse_endpoint(part)
    return {"book": book, "chapter": int(chapter_text), "verses": verses, "raw": clean}


def same_book(left: str, right: str) -> bool:
    alias = {"Psalms": "Psalm"}
    return alias.get(left, left) == alias.get(right, right)


def overlaps(left: dict | None, right: dict | None) -> bool:
    if not left or not right or not same_book(left["book"], right["book"]):
        return False
    if left["chapter"] != right["chapter"]:
        return False
    if left["verses"] is None or right["verses"] is None:
        return True
    return bool(left["verses"] & right["verses"])


def slug(value: str) -> str:
    value = value.lower().replace("–", "-").replace("—", "-")
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-")


def strong_of(label: str) -> str:
    match = re.search(r"Strong's\s+([HG]\d+[a-z]?)", label)
    return match.group(1) if match else ""


def load_source() -> str:
    text = SOURCE.read_text(encoding="utf-8")
    return re.sub(r"<svg[\s\S]*?</svg>", " ", text)


def compile_structure(text: str) -> tuple[list[dict], list[dict], list[dict], list[dict]]:
    markers: list[tuple[int, str, re.Match[str]]] = []
    patterns = {
        "opener": re.compile(
            r'<div class="opener"><span class="opnum">(\d+)</span><span class="optitle">([^<]+)</span>'
        ),
        "heading": re.compile(r"^###\s+(.+)$", re.M),
        "verse": re.compile(
            r'<div class="verse" markdown="1">\s*<p class="vref">([^<]+)</p>\s*(.*?)</div>',
            re.S,
        ),
        "rabbi": re.compile(
            r'<div class="rabbi" markdown="1">\s*<p class="rhead">([^<]+)</p>\s*(.*?)</div>',
            re.S,
        ),
        "word": re.compile(
            r'<div class="word"><div class="orig(?:\s+(?P<cls>[^"]*))?">(?P<script>[^<]*)</div>'
            r'<div class="tr">(?P<tr>[^<]*)</div><div class="st">(?P<st>[^<]*)</div>'
            r'<div class="mn">(?P<mn>[^<]*)</div></div>'
        ),
    }
    for kind, pattern in patterns.items():
        for match in pattern.finditer(text):
            markers.append((match.start(), kind, match))
    markers.sort(key=lambda item: item[0])

    topics: list[dict] = []
    topic: dict | None = None
    heading = ""
    passage: dict | None = None
    seen_ids: dict[str, int] = {}
    voices: list[dict] = []
    parallels: list[dict] = []
    word_groups: list[dict] = []
    open_words: list[dict] = []
    last_word_end = -1

    def flush_words() -> None:
        nonlocal open_words
        if open_words and passage is not None:
            word_groups.append({"passageId": passage["id"], "words": open_words})
        open_words = []

    prev_end = 0
    for position, kind, match in markers:
        gap = text[prev_end:position]
        if kind == "word" and open_words and position - last_word_end > 120:
            flush_words()
        if kind != "word":
            flush_words()

        if kind == "opener":
            number = match.group(1)
            title = unescape(match.group(2))
            topic = {
                "id": TOPIC_IDS[number],
                "number": number,
                "title": title,
                "summary": "",
                "themes": TOPIC_THEMES[number],
                "passages": [],
            }
            topics.append(topic)
            heading = title
        elif kind == "heading":
            heading = unescape(match.group(1))
        elif kind == "verse":
            if topic is None:
                raise SystemExit("Verse appeared before a chapter opener")
            reference = unescape(match.group(1)).replace(" · NASB", "").strip()
            parsed = parse_reference(reference)
            if parsed is None:
                raise SystemExit(f"Could not parse reference: {reference}")
            base = slug(reference)
            seen_ids[base] = seen_ids.get(base, 0) + 1
            passage_id = base if seen_ids[base] == 1 else f"{base}-{seen_ids[base]}"
            lead = lead_from(gap)
            if not topic["summary"] and lead:
                topic["summary"] = lead
            themes = list(topic["themes"])
            passage = {
                "id": passage_id,
                "topicId": topic["id"],
                "reference": reference,
                "book": parsed["book"],
                "translation": "NASB 2020",
                "title": heading or topic["title"],
                "lead": lead,
                "text": verse_body(match.group(2)),
                "themes": themes,
                "locationIds": [],
                "wordBridgeIds": [],
                "rabbinicIds": [],
                "parallelIds": [],
                "_parsed": parsed,
            }
            if not passage["text"]:
                raise SystemExit(f"Empty scripture text for {reference}")
            topic["passages"].append(passage)
        elif kind == "rabbi":
            heading_text = unescape(match.group(1))
            summary = html_to_text(match.group(2))
            if passage is None or topic is None:
                raise SystemExit(f"Source box before any passage: {heading_text}")
            if heading_text.startswith("From the Second Temple"):
                parallels.append(
                    {
                        "id": "josephus-antiquities-8-2",
                        "title": "Solomon asks for understanding at Gibeon",
                        "citation": "Flavius Josephus, Antiquities of the Jews 8.2.1–2",
                        "tradition": "Second Temple historian",
                        "dateLabel": "First century CE",
                        "summary": summary,
                        "explanation": (
                            "Josephus, writing in the first century, retells the night at Gibeon. "
                            "Solomon asks for a sound mind and good understanding rather than gold, "
                            "and God adds the riches and glory he did not ask for. The account sits "
                            "beside 1 Kings 3 and 2 Chronicles 1."
                        ),
                        "sourceUrl": "https://www.gutenberg.org/ebooks/2848",
                        "passageIds": [],
                        "locationIds": ["gibeon", "jerusalem"],
                        "_refs": ["1 Kings 3:5–14", "1 Kings 3:14", "2 Chronicles 1:7–12"],
                    }
                )
            else:
                voice_id = slug(heading_text.removeprefix("From the Rabbis · "))
                voices.append(
                    {
                        "id": voice_id,
                        "heading": heading_text.removeprefix("From the Rabbis · "),
                        "citation": heading_text.removeprefix("From the Rabbis · "),
                        "work": heading_text.removeprefix("From the Rabbis · "),
                        "edition": edition_for(heading_text),
                        "summary": summary,
                        "sefariaUrl": sefaria_for(heading_text),
                        "links": links_for(heading_text),
                        "passageIds": [passage["id"]],
                        "topicIds": [topic["id"]],
                    }
                )
                passage["rabbinicIds"].append(voice_id)
        elif kind == "word":
            label = unescape(match.group("st"))
            open_words.append(
                {
                    "class": (match.group("cls") or "").strip(),
                    "script": unescape(match.group("script")),
                    "transliteration": unescape(match.group("tr")),
                    "strong": strong_of(label),
                    "strongLabel": label,
                    "gloss": unescape(match.group("mn")),
                }
            )
            last_word_end = match.end()
        prev_end = match.end()
    flush_words()
    return topics, voices, parallels, word_groups


def edition_for(heading: str) -> str:
    if "Rambam" in heading or "Mishneh Torah" in heading:
        return "Eliyahu Touger translation, Moznaim Publishing, via Sefaria"
    if "Onkelos" in heading:
        return "Metsudah Chumash, Metsudah Publications, 2009, via Sefaria"
    if "Targum Jonathan" in heading:
        return "J. W. Etheridge translation, via Sefaria"
    if "Ramban" in heading:
        return "Charles B. Chavel translation, via Sefaria"
    if "Tanchuma" in heading or "Midrash" in heading or "Rabbah" in heading:
        return "The Sefaria Midrash Rabbah, 2022, where a Midrash is cited; see the card links"
    if "Pirkei Avot" in heading or "Avot" in heading:
        return "Mishnah Yomit, Dr Joshua Kulp, via Sefaria"
    if "Rashi" in heading:
        return "As cited in the Flagship Edition (Rosenbaum and Silbermann, or Judaica Press, via Sefaria)"
    return "William Davidson Edition, via Sefaria, where a Talmudic passage is cited"


def sefaria_for(heading: str) -> str:
    links = links_for(heading)
    return links[0]["url"] if links else ""


def links_for(heading: str) -> list[dict]:
    # Longer, more specific labels are listed first. A rule is skipped when an
    # earlier label already names the same work more precisely, and Onkelos is
    # not attached to a Ramban heading that merely shares a verse number.
    catalog = [
        ("Genesis 12:2", "Rashi on Genesis 12:2", "https://www.sefaria.org/Rashi_on_Genesis.12.2"),
        ("39:11", "Genesis Rabbah 39:11", "https://www.sefaria.org/Bereshit_Rabbah.39.11"),
        ("Genesis 13:2", "Rashi on Genesis 13:2", "https://www.sefaria.org/Rashi_on_Genesis.13.2"),
        ("10:1", "Mishneh Torah, Gifts to the Poor 10:1", "https://www.sefaria.org/Mishneh_Torah%2C_Gifts_to_the_Poor.10.1"),
        ("Genesis 26:12", "Rashi on Genesis 26:12", "https://www.sefaria.org/Rashi_on_Genesis.26.12"),
        ("64:7", "Genesis Rabbah 64:7", "https://www.sefaria.org/Bereshit_Rabbah.64.7"),
        ("Genesis 26:13", "Rashi on Genesis 26:13", "https://www.sefaria.org/Rashi_on_Genesis.26.13"),
        ("Genesis 30:30", "Rashi on Genesis 30:30", "https://www.sefaria.org/Rashi_on_Genesis.30.30"),
        ("Genesis 30:43", "Rashi on Genesis 30:43", "https://www.sefaria.org/Rashi_on_Genesis.30.43"),
        ("64:3", "Bereshit Rabbah 64:3", "https://www.sefaria.org/Bereshit_Rabbah.64.3"),
        ("64:6", "Bereshit Rabbah 64:6", "https://www.sefaria.org/Bereshit_Rabbah.64.6"),
        ("Ketubot 50a", "Ketubot 50a", "https://www.sefaria.org/Ketubot.50a"),
        ("7:5", "Mishneh Torah, Gifts to the Poor 7:5", "https://www.sefaria.org/Mishneh_Torah%2C_Gifts_to_the_Poor.7.5"),
        ("59:6", "Genesis Rabbah 59:6", "https://www.sefaria.org/Bereshit_Rabbah.59.6"),
        ("Deuteronomy 8:18", "Onkelos Deuteronomy 8:18", "https://www.sefaria.org/Onkelos_Deuteronomy.8.18"),
        ("Ramban on Deuteronomy 8:18", "Ramban on Deuteronomy 8:18", "https://www.sefaria.org/Ramban_on_Deuteronomy.8.18"),
        ("Deuteronomy 28:11", "Onkelos Deuteronomy 28:11", "https://www.sefaria.org/Onkelos_Deuteronomy.28.11"),
        ("Deuteronomy 28:12", "Targum Jonathan on Deuteronomy 28:12", "https://www.sefaria.org/Targum_Jonathan_on_Deuteronomy.28.12"),
        ("Psalms 23:1", "Rashi on Psalms 23:1", "https://www.sefaria.org/Rashi_on_Psalms.23.1"),
        ("Proverbs 3:9", "Rashi on Proverbs 3:9", "https://www.sefaria.org/Rashi_on_Proverbs.3.9"),
        ("Avot 3:17", "Pirkei Avot 3:17", "https://www.sefaria.org/Pirkei_Avot.3.17"),
        ("Malachi 3:10", "Rashi on Malachi 3:10", "https://www.sefaria.org/Rashi_on_Malachi.3.10"),
        ("Taanit 9a", "Taanit 9a", "https://www.sefaria.org/Taanit.9a"),
        ("Re'eh 18", "Midrash Tanchuma, Re'eh 18", "https://www.sefaria.org/Midrash_Tanchuma%2C_Re%27eh.18"),
        ("Shabbat 119a", "Shabbat 119a", "https://www.sefaria.org/Shabbat.119a"),
        ("Proverbs 10:22", "Rashi on Proverbs 10:22", "https://www.sefaria.org/Rashi_on_Proverbs.10.22"),
        ("Mishpatim 8", "Midrash Tanchuma, Mishpatim 8", "https://www.sefaria.org/Midrash_Tanchuma%2C_Mishpatim.8"),
        ("Sanhedrin 110a", "Sanhedrin 110a", "https://www.sefaria.org/Sanhedrin.110a"),
        ("Avot 4:1", "Pirkei Avot 4:1", "https://www.sefaria.org/Pirkei_Avot.4.1"),
        ("2:7", "Pirkei Avot 2:7", "https://www.sefaria.org/Pirkei_Avot.2.7"),
        ("Avot 4:9", "Pirkei Avot 4:9", "https://www.sefaria.org/Pirkei_Avot.4.9"),
        ("Kohelet Rabbah", "Kohelet Rabbah 5:18", "https://www.sefaria.org/Kohelet_Rabbah.5.18"),
        ("Chullin 91a", "Chullin 91a", "https://www.sefaria.org/Chullin.91a"),
        ("Genesis 32:25", "Rashi on Genesis 32:25", "https://www.sefaria.org/Rashi_on_Genesis.32.25"),
        ("Ramban on Genesis 32:25", "Ramban on Genesis 32:25", "https://www.sefaria.org/Ramban_on_Genesis.32.25"),
        ("Genesis 33:11", "Rashi on Genesis 33:11", "https://www.sefaria.org/Rashi_on_Genesis.33.11"),
        ("Berakhot 35b", "Berakhot 35b", "https://www.sefaria.org/Berakhot.35b"),
        ("Bava Metzia 59a", "Bava Metzia 59a", "https://www.sefaria.org/Bava_Metzia.59a"),
        ("34:9", "Vayikra Rabbah 34:9", "https://www.sefaria.org/Vayikra_Rabbah.34.9"),
        ("Proverbs 11:24", "Rashi on Proverbs 11:24", "https://www.sefaria.org/Rashi_on_Proverbs.11.24"),
        ("Bava Batra 9b", "Bava Batra 9b", "https://www.sefaria.org/Bava_Batra.9b"),
        ("Ketubot 66b", "Ketubot 66b", "https://www.sefaria.org/Ketubot.66b"),
        ("Avot 5:13", "Pirkei Avot 5:13", "https://www.sefaria.org/Pirkei_Avot.5.13"),
        ("Bava Batra 9a", "Bava Batra 9a", "https://www.sefaria.org/Bava_Batra.9a"),
        ("11a", "Bava Batra 11a", "https://www.sefaria.org/Bava_Batra.11a"),
        ("10:7", "Mishneh Torah, Gifts to the Poor 10:7", "https://www.sefaria.org/Mishneh_Torah%2C_Gifts_to_the_Poor.10.7"),
    ]
    found = []
    for needle, label, url in catalog:
        if needle not in heading or any(item["url"] == url for item in found):
            continue
        if "Onkelos" in label and "Ramban" in heading:
            continue
        if "Ramban" in label and "Onkelos" in heading and "Ramban" not in heading:
            continue
        found.append({"label": label, "url": url})
    return found


def step(role: str, term: str, script: str, transliteration: str, strong: str, gloss: str, references: list[str]) -> dict:
    return {
        "role": role,
        "term": term,
        "script": script,
        "transliteration": transliteration,
        "strong": strong,
        "gloss": gloss,
        "references": references,
    }


def curated_bridges() -> list[dict]:
    return [
        {
            "id": "bridge-berakah-eulogia",
            "title": "berakah / berakhah → eulogia",
            "summary": (
                "The flagship edition traces blessing from Abraham’s call to Jacob’s gift and Paul’s collection. "
                "In Genesis 33:11 the Hebrew word behind the gift is berakhah, and the Septuagint says labe tas eulogias mou. "
                "Paul uses that same eulogia for the Corinthians’ bountiful gift in 2 Corinthians 9:5. "
                "The edition’s word chart also lists the verb eulogeō (G2127) beside the noun eulogia (G2129)."
            ),
            "keywords": ["berakah", "berakhah", "barak", "eulogia", "eulogeo", "blessing", "bountiful gift"],
            "steps": [
                step("hebrew", "barak", "בָּרַךְ", "barak", "H1288", "to bless", ["Genesis 12:1–3"]),
                step("hebrew", "berakah", "בְּרָכָה", "berakah / berakhah", "H1293", "a blessing, a gift", ["Genesis 12:2", "Genesis 33:11"]),
                step("septuagint", "eulogeō", "", "eulogeō", "G2127", "to bless. Named on the flagship word chart beside eulogia. The chart does not print the Greek consonants for this verb.", ["Genesis 12:2"]),
                step("septuagint", "eulogia", "εὐλογία", "eulogia", "G2129", "blessing, a good word spoken. Genesis 33:11 LXX: labe tas eulogias mou.", ["Genesis 33:11"]),
                step("new-testament", "eulogia", "εὐλογία", "eulogia", "G2129", "Paul’s name for a bountiful gift, and the blessing of Abraham in Galatians", ["2 Corinthians 9:5", "Galatians 3:14", "Ephesians 1:3"]),
            ],
            "_refs": ["Genesis 12:1–3", "Genesis 33:11", "Galatians 3:13–14", "Ephesians 1:3–14", "2 Corinthians 9:1–5"],
        },
        {
            "id": "bridge-chayil-dynamis",
            "title": "chayil → dynamis",
            "summary": (
                "At Deuteronomy 8:18 the flagship edition reads koach la'asot chayil, “power to make wealth”. "
                "The Septuagint renders koach with ischys (G2479) and chayil with dynamis (G1411): "
                "autos soi didōsi tēn ischyn tou poiēsai dynamin. "
                "The same dynamis family appears when Paul says God is able (dynatei) to make all grace abound in 2 Corinthians 9:8. "
                "The edition’s chart also points to Ephesians 1:19 for dynamis."
            ),
            "keywords": ["chayil", "koach", "dynamis", "ischys", "dynatei", "wealth", "deuteronomy"],
            "steps": [
                step("hebrew", "koach", "כֹּחַ", "koach", "H3581", "power, strength, ability", ["Deuteronomy 8:18"]),
                step("hebrew", "chayil", "חַיִל", "chayil", "H2428", "strength, wealth, resources", ["Deuteronomy 8:18"]),
                step("hebrew", "berith", "בְּרִית", "berith", "H1285", "covenant. Wealth is given to confirm the covenant.", ["Deuteronomy 8:18"]),
                step("septuagint", "ischys / dynamis", "ἰσχύς / δύναμις", "ischys / dynamis", "G2479", "ischys translates koach. dynamis (G1411) translates chayil.", ["Deuteronomy 8:18"]),
                step("new-testament", "dynatei", "", "dynatei", "G1411", "God is able. The flagship chart also names Ephesians 1:19.", ["2 Corinthians 9:8"]),
            ],
            "_refs": ["Deuteronomy 8:11–18", "Deuteronomy 8:18", "2 Corinthians 9:6–11"],
        },
        {
            "id": "bridge-tsalach-euodoo",
            "title": "tsalach → euodoō",
            "summary": (
                "In Genesis 24:40 the Hebrew for a successful journey is tsalach (H6743). "
                "The Septuagint uses euodoō (G2137), the verb John uses in 3 John 2, and the edition notes that angelos, “angel”, stands in the same sentence. "
                "Psalm 1:3 LXX uses kateuodoō, an intensified form of the same verb. "
                "Paul uses euodoō again of the church in Corinth in 1 Corinthians 16:2. "
                "The edition’s chart also names Romans 1:10 among the New Testament echoes. No separate Strong’s number is given for kateuodoō or angelos."
            ),
            "keywords": ["tsalach", "euodoo", "kateuodoo", "prosper", "journey", "3 John"],
            "steps": [
                step("hebrew", "tsalach", "צָלַח", "tsalach", "H6743", "to prosper, to succeed", ["Genesis 24:40", "Joshua 1:8", "Psalm 1:3"]),
                step("septuagint", "euodoō / kateuodoō", "εὐοδόω / κατευοδόω", "euodoō / kateuodoō", "G2137", "to prosper, to have a good journey. kateuodoō is the intensified form in LXX Psalm 1:3.", ["Genesis 24:40", "Psalm 1:3"]),
                step("new-testament", "euodoō", "εὐοδόω", "euodoō", "G2137", "to prosper in all respects, and to prosper week by week", ["3 John 2", "1 Corinthians 16:2"]),
            ],
            "_refs": ["Genesis 24:40", "Psalm 1:1–3", "Joshua 1:8", "3 John 2–4", "1 Corinthians 16:2"],
        },
        {
            "id": "bridge-ashar-ploutizo",
            "title": "ashar → ploutizō",
            "summary": (
                "The flagship chart reads the Hebrew of Proverbs 10:22 as ashar in the hiphil (H6238). "
                "The edition reports the Septuagint as “The blessing of the Lord is upon the head of the righteous; it makes rich (ploutizei).” "
                "ploutizō is G4148. Paul uses that verb in 2 Corinthians 6:10 and 2 Corinthians 9:11. "
                "The chart also points to plouteō in 2 Corinthians 8:9."
            ),
            "keywords": ["ashar", "ploutizo", "ploutizei", "enrich", "proverbs 10"],
            "steps": [
                step("hebrew", "ashar", "", "ashar (hiphil)", "H6238", "The chart’s Hebrew for Proverbs 10:22. The edition does not print the Hebrew consonants on this row.", ["Proverbs 10:22"]),
                step("septuagint", "ploutizō", "πλουτίζω", "ploutizō", "G4148", "to make rich, to enrich", ["Proverbs 10:22"]),
                step("new-testament", "ploutizō", "πλουτίζω", "ploutizō", "G4148", "making many rich, and enriched for liberality. See also plouteō, G4147, in 2 Corinthians 8:9.", ["2 Corinthians 6:10", "2 Corinthians 9:11"]),
            ],
            "_refs": ["Proverbs 10:22", "2 Corinthians 6:10", "2 Corinthians 9:6–15", "2 Corinthians 8:8–15"],
        },
        {
            "id": "bridge-pazar-speiro",
            "title": "pazar → speirō",
            "summary": (
                "The flagship chart names the Hebrew of Proverbs 11:24 as pazar, “scatters” (H6340). "
                "The Septuagint translates that scattering with speirō (G4687), “those who sow their own”. "
                "Paul uses speirō for sowing and reaping in 2 Corinthians 9:6. The chart also points to Isaiah 55:10."
            ),
            "keywords": ["pazar", "speiro", "sow", "scatter", "proverbs 11"],
            "steps": [
                step("hebrew", "pazar", "", "pazar", "H6340", "scatters. The chart does not print the Hebrew consonants on this row.", ["Proverbs 11:24"]),
                step("septuagint", "speirō", "σπείρω", "speirō", "G4687", "to sow seed", ["Proverbs 11:24"]),
                step("new-testament", "speirō", "σπείρω", "speirō", "G4687", "the one who sows generously", ["2 Corinthians 9:6", "2 Corinthians 9:10"]),
            ],
            "_refs": ["Proverbs 11:24–25", "2 Corinthians 9:6–11"],
        },
        {
            "id": "bridge-perisseuo-autarkeia",
            "title": "perisseuō and autarkeia",
            "summary": (
                "In 2 Corinthians 9:8 the flagship edition reads autarkeia (G841) as all sufficiency, and perisseuō (G4052) as overflow. "
                "perisseuō belongs to the same family as perissos (G4053) in John 10:10, where abundant life is zōē (G2222) in overflow. "
                "The purpose in Paul’s sentence is an abundance for every good deed."
            ),
            "keywords": ["perisseuo", "autarkeia", "perissos", "zoe", "overflow", "sufficiency"],
            "steps": [
                step("new-testament", "zōē", "ζωή", "zōē", "G2222", "life, the life of God", ["John 10:10"]),
                step("new-testament", "perissos", "περισσός", "perissos", "G4053", "abundant, overflowing, more than enough", ["John 10:10"]),
                step("new-testament", "perisseuō", "περισσεύω", "perisseuō", "G4052", "to abound, overflow, have more than enough", ["2 Corinthians 9:8"]),
                step("new-testament", "autarkeia", "αὐτάρκεια", "autarkeia", "G841", "sufficiency, contentment, enough", ["2 Corinthians 9:8"]),
            ],
            "_refs": ["John 10:10", "2 Corinthians 9:6–11"],
        },
        {
            "id": "bridge-pleroo",
            "title": "plēroō",
            "summary": (
                "In Philippians 4:19 the flagship edition reads plērōsei, from plēroō (G4137): to fill to the full, to supply completely. "
                "Paul has just thanked the church at Philippi for gifts sent more than once. The supply is according to God’s riches in glory in Christ Jesus."
            ),
            "keywords": ["pleroo", "plerosi", "supply", "philippi", "fill"],
            "steps": [
                step("new-testament", "plēroō", "πληρόω", "plēroō", "G4137", "to fill to the full, supply completely. The form in the verse is plērōsei.", ["Philippians 4:19"]),
            ],
            "_refs": ["Philippians 4:14–19", "Philippians 4:11–13"],
        },
        {
            "id": "bridge-hundredfold",
            "title": "me'ah she'arim → hekatontaplasiōn",
            "summary": (
                "Isaac reaped a hundredfold, me'ah she'arim (H8180), in a famine year at Gerar. "
                "The flagship edition sets that beside Jesus’ promise of a hundred times as much, hekatontaplasiōn (G1542), in Mark 10:30. "
                "No Septuagint equivalent is recorded for this pair in the edition."
            ),
            "keywords": ["hundredfold", "meah", "shearim", "hekatontaplasion", "isaac", "mark 10"],
            "steps": [
                step("hebrew", "me'ah she'arim", "מֵאָה שְׁעָרִים", "me'ah she'arim", "H8180", "a hundredfold; a hundred measures", ["Genesis 26:12"]),
                step("new-testament", "hekatontaplasiōn", "ἑκατονταπλασίων", "hekatontaplasiōn", "G1542", "a hundredfold, a hundred times as much", ["Mark 10:30"]),
            ],
            "_refs": ["Genesis 26:12–14", "Mark 10:28–30"],
        },
        {
            "id": "bridge-kabed",
            "title": "kabed",
            "summary": (
                "The flagship edition says the word “rich” in Genesis 13:2 is kabed (H3513), “heavy”. "
                "Rashi reads “very rich” as “very heavy”, laden with livestock, silver, and gold. "
                "The edition does not record a Septuagint or New Testament bridge for this word."
            ),
            "keywords": ["kabed", "heavy", "rich", "genesis 13"],
            "steps": [
                step("hebrew", "kabed", "", "kabed", "H3513", "heavy. The edition gives the transliteration and number in the prose, not a separate consonant card.", ["Genesis 13:2"]),
            ],
            "_refs": ["Genesis 13:2, 5–6"],
        },
        {
            "id": "bridge-seed-heir",
            "title": "sperma and klēronomos",
            "summary": (
                "In Galatians 3 the flagship edition sets sperma (G4690), seed, and klēronomos (G2818), heir, beside eulogia. "
                "The seed of Abraham is named as Christ, and those who belong to Christ are heirs according to promise. "
                "These two cards are Greek New Testament words in the edition. A separate Hebrew step is not printed there."
            ),
            "keywords": ["sperma", "kleronomos", "seed", "heir", "galatians"],
            "steps": [
                step("new-testament", "sperma", "σπέρμα", "sperma", "G4690", "seed, offspring", ["Galatians 3:16", "Galatians 3:29"]),
                step("new-testament", "klēronomos", "κληρονόμος", "klēronomos", "G2818", "an heir, one who inherits", ["Galatians 3:29", "Galatians 4:7"]),
            ],
            "_refs": ["Galatians 3:16, 29", "Galatians 4:1–7", "Romans 4:13"],
        },
        {
            "id": "bridge-became-poor",
            "title": "plousios, ptōcheuō, plouteō",
            "summary": (
                "The flagship edition reads 2 Corinthians 8:9 with three Greek words: plousios (G4145), rich; "
                "ptōcheuō (G4433), to become poor; and plouteō (G4147), to be rich. "
                "Though he was rich, he became poor, so that through his poverty you might become rich."
            ),
            "keywords": ["plousios", "ptocheuo", "plouteo", "became poor", "2 corinthians 8"],
            "steps": [
                step("new-testament", "plousios", "πλούσιος", "plousios", "G4145", "rich, wealthy", ["2 Corinthians 8:9"]),
                step("new-testament", "ptōcheuō", "πτωχεύω", "ptōcheuō", "G4433", "to be poor, to become poor", ["2 Corinthians 8:9"]),
                step("new-testament", "plouteō", "πλουτέω", "plouteō", "G4147", "to be rich, to become rich", ["2 Corinthians 8:9"]),
            ],
            "_refs": ["2 Corinthians 8:8–15"],
        },
        {
            "id": "bridge-huperekperissou",
            "title": "huperekperissou",
            "summary": (
                "The flagship edition reads Ephesians 3:20 as huperekperissou (G5238b): beyond all measure, superabundantly. "
                "It places the word in the same overflow family as perissos and perisseuō. "
                "The number is printed in the edition as G5238b."
            ),
            "keywords": ["huperekperissou", "superabundantly", "ephesians 3"],
            "steps": [
                step("new-testament", "huperekperissou", "", "huperekperissou", "G5238b", "beyond all measure, superabundantly", ["Ephesians 3:20"]),
            ],
            "_refs": ["Ephesians 3:20"],
        },
    ]


def extra_voices() -> list[dict]:
    return [
        {
            "id": "voice-shekalim-fiery-half-shekel",
            "heading": "Yerushalmi Shekalim 1:4 and Rashi on Exodus 30:13",
            "citation": "Jerusalem Talmud Shekalim 1:4; Rashi on Exodus 30:13",
            "work": "Jerusalem Talmud and Rashi",
            "edition": "Heinrich W. Guggenheimer, The Jerusalem Talmud (De Gruyter), and M. Rosenbaum and A. M. Silbermann, Pentateuch with Rashi’s commentary, both via Sefaria",
            "summary": (
                "Both texts tell of the half-shekel shown to Moses. "
                "Guggenheimer’s Yerushalmi Shekalim 1:4 reports: “Rebbi Meïr said, like a kind of coin made of fire did the Holy One, praise to Him, bring out from under the Throne of Glory and showed it to Moses. He said to him, this they shall give (Ex. 30:13), like this they shall give.” "
                "Rosenbaum and Silbermann’s Rashi on Exodus 30:13 says: “He (God) showed him (Moses) a kind of fiery coin the weight of which was half a shekel and said to him, ‘Like this shall they give’” and points to Midrash Tanchuma, Ki Tisa 9. "
                "The half-shekel was a set sacred gift, not a vague idea of generosity."
            ),
            "sefariaUrl": "https://www.sefaria.org/Jerusalem_Talmud_Shekalim.1.4",
            "links": [
                {"label": "Jerusalem Talmud Shekalim 1:4", "url": "https://www.sefaria.org/Jerusalem_Talmud_Shekalim.1.4"},
                {"label": "Rashi on Exodus 30:13", "url": "https://www.sefaria.org/Rashi_on_Exodus.30.13"},
            ],
            "passageIds": [],
            "topicIds": ["05-delights-in-prosperity", "09-sowing-and-reaping"],
            "_refs": ["Malachi 3:8–12", "Deuteronomy 14:22–23"],
        },
        {
            "id": "voice-bava-batra-10a",
            "heading": "Bava Batra 10a",
            "citation": "Babylonian Talmud, Bava Batra 10a",
            "work": "Babylonian Talmud",
            "edition": "William Davidson Edition, via Sefaria",
            "summary": (
                "Davidson’s Bava Batra 10a records a baraita: “Rabbi Meir would say: An opponent may bring an argument against you and say to you: If your God loves the poor, for what reason does He not support them Himself? In such a case, say to him: He commands us to act as His agents in sustaining the poor, so that through them we will be credited with the performance of mitzvot and therefore be saved from the judgment of Gehinnom.” "
                "The same page goes on to the debate between Turnus Rufus and Rabbi Akiva about that agency. "
                "This is a different folio from Bava Batra 9a and 11a, which the flagship edition quotes on charity and King Munbaz."
            ),
            "sefariaUrl": "https://www.sefaria.org/Bava_Batra.10a",
            "links": [{"label": "Bava Batra 10a", "url": "https://www.sefaria.org/Bava_Batra.10a"}],
            "passageIds": [],
            "topicIds": ["09-sowing-and-reaping", "10-his-riches"],
            "_refs": ["Deuteronomy 15:4–8", "Proverbs 11:24–25", "2 Corinthians 9:6–11"],
        },
        {
            "id": "voice-vayikra-rabbah-34-8",
            "heading": "Vayikra Rabbah 34:8",
            "citation": "Vayikra Rabbah 34:8",
            "work": "Leviticus Rabbah",
            "edition": "The Sefaria Midrash Rabbah, 2022",
            "summary": (
                "In Vayikra Rabbah 34:8, Rabbi Simon in the name of Rabbi Elazar sets out four approaches to kindness. "
                "The first is Abraham, who stood by the angels under the tree (Genesis 18:8) though they were not in need, and whose descendants were met with manna, the spring, quail, and the clouds of glory. "
                "The section closes with Rabbi Yehoshua: “More than what the homeowner does for the poor person, the poor person does for the homeowner,” read from Ruth’s words about Boaz (Ruth 2:19). "
                "The flagship edition’s own box is the next section, Vayikra Rabbah 34:9."
            ),
            "sefariaUrl": "https://www.sefaria.org/Vayikra_Rabbah.34.8",
            "links": [
                {"label": "Vayikra Rabbah 34:8", "url": "https://www.sefaria.org/Vayikra_Rabbah.34.8"},
                {"label": "Vayikra Rabbah 34:9", "url": "https://www.sefaria.org/Vayikra_Rabbah.34.9"},
            ],
            "passageIds": [],
            "topicIds": ["09-sowing-and-reaping"],
            "_refs": ["Deuteronomy 15:4–8", "Genesis 18:18–19"],
        },
        {
            "id": "voice-niddah-70b",
            "heading": "Niddah 70b",
            "citation": "Babylonian Talmud, Niddah 70b",
            "work": "Babylonian Talmud",
            "edition": "William Davidson Edition, via Sefaria",
            "summary": (
                "Davidson’s Niddah 70b records the Alexandrians’ question to Rabbi Yehoshua: “What should a person do to become wealthy?” "
                "He answered: “He should increase his time involved in merchandise and conduct his business faithfully.” "
                "They replied that many had done so and had not become rich. "
                "He said they should pray for mercy from the One to whom wealth belongs, quoting Haggai 2:8, “Mine is the silver, and Mine the gold.” "
                "The Gemara adds that the prayer, without the honest business, does not suffice."
            ),
            "sefariaUrl": "https://www.sefaria.org/Niddah.70b",
            "links": [{"label": "Niddah 70b", "url": "https://www.sefaria.org/Niddah.70b"}],
            "passageIds": [],
            "topicIds": ["04-power-to-make-wealth", "06-solomon"],
            "_refs": ["Deuteronomy 8:18", "Haggai 2:7–9"],
        },
        {
            "id": "voice-beitzah-16a",
            "heading": "Beitzah 16a",
            "citation": "Babylonian Talmud, Beitzah 16a",
            "work": "Babylonian Talmud",
            "edition": "William Davidson Edition, via Sefaria",
            "summary": (
                "Davidson’s Beitzah 16a teaches: “A person’s entire livelihood is allocated to him during the period from Rosh HaShana to Yom Kippur. "
                "During that time, as each individual is judged, it is decreed exactly how much money he will earn for all his expenditures of the coming year, except for expenditures for Shabbatot, and expenditures for Festivals, and expenditures for the school fees of his sons’ Torah study.” "
                "If a person reduces those gifts, the income is reduced. If he increases them, the income is increased. "
                "The page then tells of Shammai setting the finer animal aside for Shabbat, and of Hillel trusting God day by day."
            ),
            "sefariaUrl": "https://www.sefaria.org/Beitzah.16a",
            "links": [{"label": "Beitzah 16a", "url": "https://www.sefaria.org/Beitzah.16a"}],
            "passageIds": [],
            "topicIds": ["05-delights-in-prosperity", "10-his-riches"],
            "_refs": ["Psalm 23", "Philippians 4:19"],
        },
        {
            "id": "voice-bava-metzia-42a",
            "heading": "Bava Metzia 42a",
            "citation": "Babylonian Talmud, Bava Metzia 42a",
            "work": "Babylonian Talmud",
            "edition": "William Davidson Edition, via Sefaria",
            "summary": (
                "Davidson’s Bava Metzia 42a records Rabbi Yitzḥak: “A person should always divide his money into three; he should bury one-third in the ground, and invest one-third in business, and keep one-third in his possession.” "
                "The same teacher says: “Blessing is found only in a matter concealed from the eye,” from Deuteronomy 28:8, “The Lord will command blessing with you in your storehouses.” "
                "The sugya adds that blessing is not found in what is already weighed, measured, or counted. "
                "This is a different page from Bava Metzia 59a, which the flagship edition quotes on the honour of a wife."
            ),
            "sefariaUrl": "https://www.sefaria.org/Bava_Metzia.42a",
            "links": [{"label": "Bava Metzia 42a", "url": "https://www.sefaria.org/Bava_Metzia.42a"}],
            "passageIds": [],
            "topicIds": ["04-power-to-make-wealth", "07-small-jars"],
            "_refs": ["Deuteronomy 28:1–14", "Deuteronomy 28:8"],
        },
    ]


def extra_parallels() -> list[dict]:
    return [
        {
            "id": "scroll-damascus-document-wealth",
            "title": "Wealth as one of Belial’s three nets",
            "citation": "Damascus Document (CD) 4:15–18",
            "tradition": "Dead Sea Scrolls / Cairo Damascus Document",
            "dateLabel": "Second Temple; Qumran copies and the medieval Cairo manuscripts",
            "summary": (
                "The Damascus Document interprets Isaiah 24:17, “fear and the pit and the snare”, as three nets of Belial. "
                "A public transcription of the Cairo text phrases the line: the first is fornication, the second is wealth, and the third is defiling the sanctuary. "
                "Whoever escapes one is caught in another."
            ),
            "explanation": (
                "This is a Second Temple warning, not a rejection of every possession. "
                "Wealth is named as something that can be made to look like righteousness and still ensnare a community. "
                "Read it beside Solomon, who received riches he did not ask for and later turned his heart away, and beside the prophets’ contrast between wealth that benefits and wealth that harms."
            ),
            "sourceUrl": "https://ccat.sas.upenn.edu/rak/courses/225/CD1910.html",
            "passageIds": [],
            "locationIds": ["jerusalem"],
            "_refs": ["1 Kings 11:1–13", "1 Kings 11:9", "Ecclesiastes 5:10–17", "Proverbs 10:22"],
        },
        {
            "id": "scroll-community-rule-property",
            "title": "Property brought into the community",
            "citation": "Community Rule (1QS) 6:18–23",
            "tradition": "Dead Sea Scrolls, Qumran Cave 1",
            "dateLabel": "Second Temple, Cave 1 manuscript",
            "summary": (
                "Column 6 of the Community Rule sets a staged entrance. "
                "After a first year, if the Many receive the candidate, his property and earnings are handed to the overseer and written in an account, but they are not yet spent for the Many. "
                "After a second year, if he is enrolled, his property is mixed with the community’s, and his counsel belongs to the community. "
                "A person who lies about property is excluded from the pure food for a year."
            ),
            "explanation": (
                "The Yahad guarded a common purse with examinations and a written account. "
                "Acts 2:44–45 describes believers holding all things in common and sharing as anyone had need. "
                "The two arrangements are not the same, but both treat possessions as something a holy community handles in the open, for the sake of the whole people."
            ),
            "sourceUrl": "https://intertextual.bible/read/1qs/6",
            "passageIds": [],
            "locationIds": [],
            "_refs": ["Acts 2:44–47"],
        },
        {
            "id": "ben-sira-31-wealth",
            "title": "Ben Sira on wealth that steals sleep",
            "citation": "Ben Sira 31:1, 5, 8",
            "tradition": "Second Temple wisdom",
            "dateLabel": "Early second century BCE",
            "summary": (
                "The 1899 Cambridge edition of Ben Sira, hosted on Sefaria, says of the rich that wakefulness wastes the flesh (31:1). "
                "Verse 5 says: “He that pursueth after gold shall not be innocent.” "
                "Verse 8 says: “Blessed is the man that hath been found perfect; And that hath not gone aside after mammon.”"
            ),
            "explanation": (
                "Ben Sira is a Jerusalem wisdom book from before the Maccabean crisis. "
                "It stands near Proverbs and near the later rabbinic question “Who is rich?” "
                "Wealth is not condemned in the abstract. The danger is pursuit of gold, loss of sleep, and turning aside after mammon. "
                "The person who can be trusted with gold and does not turn aside is called blessed."
            ),
            "sourceUrl": "https://www.sefaria.org/Ben_Sira.31",
            "passageIds": [],
            "locationIds": ["jerusalem"],
            "_refs": ["Proverbs 10:22", "Proverbs 11:24–25", "Psalm 128:1–4", "Ecclesiastes 5:10–17"],
        },
    ]


LOCATIONS = [
    {
        "id": "ur",
        "ancientName": "Ur of the Chaldeans",
        "modernName": "Tell el-Muqayyar, near Nasiriyah",
        "country": "Iraq",
        "latitude": 30.9617072,
        "longitude": 46.1051742,
        "pinned": True,
        "identification": "The ziggurat site of ancient Ur. Abram’s call in this study is Genesis 12:1–3, the command to leave his country. Genesis 11:28, 11:31, and 15:7 name that city Ur of the Chaldeans. Those verses are not quoted as NASB text in the flagship edition, so they are cited here without a fabricated quotation.",
        "role": "The country Abram left when God promised to bless him and to bless the families of the earth through him.",
        "_refs": ["Genesis 12:1–3", "Genesis 24:1–10", "Genesis 15:7"],
        "_keywords": [],
    },
    {
        "id": "haran",
        "ancientName": "Haran",
        "modernName": "Harran, Şanlıurfa Province",
        "country": "Türkiye",
        "latitude": 36.8710059,
        "longitude": 39.0251364,
        "pinned": True,
        "identification": "Harran in south-eastern Türkiye, the city Jacob travelled toward and the region of Abraham’s kin. Coordinates from OpenStreetMap.",
        "role": "Jacob set out from Beersheba toward Haran. Abraham’s servant went to Mesopotamia, to the city of Nahor, to find a wife for Isaac.",
        "_refs": [],
        "_keywords": ["Haran", "Mesopotamia", "Nahor"],
    },
    {
        "id": "beersheba",
        "ancientName": "Beersheba",
        "modernName": "Be'er Sheva",
        "country": "Israel",
        "latitude": 31.2457442,
        "longitude": 34.7925181,
        "pinned": True,
        "identification": "Modern Be'er Sheva. Coordinates from OpenStreetMap.",
        "role": "God appeared to Isaac at Beersheba. Jacob departed from Beersheba. In Solomon’s days Judah and Israel lived from Dan even to Beersheba.",
        "_refs": [],
        "_keywords": ["Beersheba"],
    },
    {
        "id": "gerar",
        "ancientName": "Gerar",
        "modernName": "Tel Haror, western Negev",
        "country": "Israel",
        "latitude": 31.3819226,
        "longitude": 34.6071273,
        "pinned": True,
        "identification": "Often identified with Tel Haror. The identification is a scholarly proposal, not a verse in the flagship edition. Coordinates from OpenStreetMap for Tel Haror.",
        "role": "In a famine Isaac went to Gerar. He sowed in that land and reaped a hundredfold, and the Lord blessed him.",
        "_refs": [],
        "_keywords": ["Gerar"],
    },
    {
        "id": "gibeon",
        "ancientName": "Gibeon",
        "modernName": "al-Jib",
        "country": "West Bank",
        "latitude": 31.8510285,
        "longitude": 35.1823349,
        "pinned": True,
        "identification": "The village of al-Jib, the usual identification of Gibeon. Coordinates from OpenStreetMap.",
        "role": "At Gibeon the Lord appeared to Solomon by night and said, “Ask what you wish Me to give you.” Solomon asked for an understanding heart. Riches and honour were added.",
        "_refs": ["2 Chronicles 1:7–12"],
        "_keywords": ["Gibeon"],
    },
    {
        "id": "jerusalem",
        "ancientName": "Jerusalem",
        "modernName": "The Old City of Jerusalem",
        "country": "Jerusalem",
        "latitude": 31.7782872,
        "longitude": 35.2319526,
        "pinned": True,
        "identification": "The Old City. Mount Moriah, where the flagship edition sets the oath after the offering of Isaac, is traditionally located at the Temple Mount within this city. Coordinates from OpenStreetMap.",
        "role": "Melchizedek’s Salem is traditionally read as Jerusalem. Solomon’s house, the queen of Sheba’s visit, the temple gift, and the church in Acts all meet here.",
        "_refs": [],
        "_keywords": ["Jerusalem", "Moriah"],
    },
    {
        "id": "salem",
        "ancientName": "Salem",
        "modernName": "Traditionally the Old City of Jerusalem",
        "country": "Jerusalem",
        "latitude": 31.7782872,
        "longitude": 35.2319526,
        "pinned": True,
        "identification": "Genesis 14:18 calls Melchizedek king of Salem. Jewish and Christian tradition identifies Salem with Jerusalem. This pin uses Jerusalem’s coordinates and says so. The map offsets the marker slightly so it can be selected beside the Jerusalem pin.",
        "role": "Melchizedek brought out bread and wine, blessed Abram, and received a tenth. Abram refused the king of Sodom’s wealth so that no one could say, “I have made Abram rich.”",
        "_refs": [],
        "_keywords": ["Salem"],
    },
    {
        "id": "bethel",
        "ancientName": "Bethel",
        "modernName": "Beitin",
        "country": "West Bank",
        "latitude": 31.9258598,
        "longitude": 35.2397714,
        "pinned": True,
        "identification": "The village of Beitin, the usual identification of Bethel. Coordinates from OpenStreetMap.",
        "role": "Jacob, travelling toward Haran, heard the covenant promise at Bethel and vowed a tenth. Years later the God of Bethel told him to return to the land of his birth.",
        "_refs": [],
        "_keywords": ["Bethel"],
    },
    {
        "id": "dan",
        "ancientName": "Dan",
        "modernName": "Tel Dan",
        "country": "Israel",
        "latitude": 33.2421211,
        "longitude": 35.6454181,
        "pinned": True,
        "identification": "Tel Dan, at the foot of Mount Hermon. Coordinates from OpenStreetMap.",
        "role": "The northern edge of the land in Solomon’s peaceful reign: everyone under vine and fig tree, from Dan even to Beersheba.",
        "_refs": [],
        "_keywords": [r"\bDan\b"],
    },
    {
        "id": "damascus",
        "ancientName": "Damascus",
        "modernName": "Damascus",
        "country": "Syria",
        "latitude": 33.5130695,
        "longitude": 36.3095814,
        "pinned": True,
        "identification": "Damascus, Syria. Coordinates from OpenStreetMap. The pin marks the city named in Abraham’s complaint, not a claim about Eliezer’s exact house.",
        "role": "Abram said the heir of his house was Eliezer of Damascus, before God promised a son from Abram’s own body.",
        "_refs": [],
        "_keywords": ["Damascus"],
    },
    {
        "id": "tekoa",
        "ancientName": "Tekoa",
        "modernName": "Tuqu'",
        "country": "West Bank",
        "latitude": 31.6380939,
        "longitude": 35.2187556,
        "pinned": True,
        "identification": "Tuqu', south of Bethlehem, the usual identification of Tekoa. Coordinates from OpenStreetMap.",
        "role": "Jehoshaphat’s people went out toward the wilderness of Tekoa. He told Judah and Jerusalem to trust the Lord, and the spoil took three days to gather.",
        "_refs": [],
        "_keywords": ["Tekoa"],
    },
    {
        "id": "sheba",
        "ancientName": "Sheba",
        "modernName": "Ma'rib, the heartland of ancient Saba",
        "country": "Yemen",
        "latitude": 15.4578788,
        "longitude": 45.3230242,
        "pinned": True,
        "identification": "The kingdom of Saba is commonly placed in the Ma'rib region of Yemen. The queen’s exact route to Jerusalem is not mapped here. Coordinates from OpenStreetMap for Ma'rib.",
        "role": "The queen of Sheba came to Jerusalem with gold, balsam oil, and precious stones, and heard Solomon’s wisdom. Scripture also speaks of the gold of Sheba and of camels from Sheba bringing gold and frankincense.",
        "_refs": [],
        "_keywords": ["Sheba"],
    },
    {
        "id": "ophir",
        "ancientName": "Ophir",
        "modernName": "Not identified",
        "country": "Unidentified",
        "latitude": None,
        "longitude": None,
        "pinned": False,
        "identification": "Ophir is named as the source of gold and almug wood brought by the ships of Hiram. Its harbour has not been securely identified. This app does not invent a pin in Arabia, Africa, or India.",
        "role": "Hiram’s ships brought gold from Ophir, with almug trees and precious stones. David also set aside gold of Ophir for the temple.",
        "_refs": [],
        "_keywords": ["Ophir"],
    },
    {
        "id": "corinth",
        "ancientName": "Corinth",
        "modernName": "Ancient Corinth",
        "country": "Greece",
        "latitude": 37.9051359,
        "longitude": 22.8764381,
        "pinned": True,
        "identification": "The archaeological site of Ancient Corinth. Coordinates from OpenStreetMap.",
        "role": "Paul wrote the great giving chapters, 2 Corinthians 8 and 9, to the church in Corinth, and told that church to set aside gifts as each one prospered.",
        "_refs": [],
        "_keywords": ["Corinth"],
        "_books": ["1 Corinthians", "2 Corinthians"],
    },
    {
        "id": "philippi",
        "ancientName": "Philippi",
        "modernName": "Philippi, beside Krinides",
        "country": "Greece",
        "latitude": 41.0132841,
        "longitude": 24.2839744,
        "pinned": True,
        "identification": "The archaeological site of Philippi, near modern Krinides in the Kavala region. Coordinates from OpenStreetMap.",
        "role": "The church at Philippi shared with Paul in giving and receiving. He promised that God would supply all their needs according to his riches in glory.",
        "_refs": [],
        "_keywords": ["Philippi"],
        "_books": ["Philippians"],
    },
]


def passage_blob(passage: dict) -> str:
    return "\n".join([passage["reference"], passage["title"], passage["lead"], passage["text"]])


def link_references(passages: list[dict], refs: list[str]) -> list[str]:
    ids: list[str] = []
    for ref in refs:
        parsed = parse_reference(ref)
        for passage in passages:
            if overlaps(parsed, passage["_parsed"]) and passage["id"] not in ids:
                ids.append(passage["id"])
    return ids


def keyword_hit(passage: dict, keyword: str) -> bool:
    blob = passage_blob(passage)
    if keyword.startswith("\\b") or "\\b" in keyword:
        return re.search(keyword, blob) is not None
    return keyword in blob


def auto_bridges(groups: list[dict], curated: list[dict], passages: list[dict]) -> list[dict]:
    covered_strong = {step["strong"] for bridge in curated for step in bridge["steps"] if step["strong"]}
    covered_tr = set()
    for bridge in curated:
        for item in bridge["steps"]:
            for part in re.split(r"[/ ]+", item["transliteration"].lower()):
                if part:
                    covered_tr.add(part.strip(".,"))
    by_id = {passage["id"]: passage for passage in passages}
    cards = []
    for group in groups:
        unused = []
        for word in group["words"]:
            tr = word["transliteration"].split("/")[0].strip().lower()
            if word["strong"] and word["strong"] in covered_strong:
                continue
            if tr and tr in covered_tr:
                continue
            unused.append(word)
        if not unused:
            continue
        passage = by_id[group["passageId"]]
        role_for = {"heb": "hebrew", "grk": "septuagint"}
        steps = []
        for word in unused:
            role = role_for.get(word["class"], "new-testament")
            steps.append(
                step(
                    role,
                    word["transliteration"],
                    word["script"],
                    word["transliteration"],
                    word["strong"],
                    word["gloss"],
                    [passage["reference"]],
                )
            )
        title = " / ".join(word["transliteration"] for word in unused)
        cards.append(
            {
                "id": "lexicon-" + slug(title) + "-" + passage["id"],
                "title": title,
                "summary": " ".join(f"{word['transliteration']}: {word['gloss']}." for word in unused)
                + " Recorded from the flagship edition’s word card and kept on the passage where it appears.",
                "keywords": [word["transliteration"] for word in unused],
                "steps": steps,
                "passageIds": [passage["id"]],
            }
        )
    return cards


def strip_private(item: dict, keys: tuple[str, ...]) -> dict:
    return {key: value for key, value in item.items() if key not in keys}


def numbering_note(voices: list[dict]) -> None:
    note = (
        " The flagship edition adds a numbering note: the Talmud cites this verse as Genesis 32:25, "
        "because the Hebrew Bible numbers it that way. In the NASB it is Genesis 32:24."
    )
    for voice in voices:
        if voice["id"].startswith("talmud-chullin-91a") or voice["id"] == "chullin-91a":
            if "Genesis 32:24" not in voice["summary"]:
                voice["summary"] = voice["summary"].rstrip() + note


def build() -> dict:
    text = load_source()
    topics, voices, parallels, word_groups = compile_structure(text)
    passages = [passage for topic in topics for passage in topic["passages"]]
    numbering_note(voices)

    bridges = curated_bridges()
    for bridge in bridges:
        bridge["passageIds"] = link_references(passages, bridge.pop("_refs"))
    bridges.extend(auto_bridges(word_groups, bridges, passages))

    voices.extend(extra_voices())
    seen_voice_ids: dict[str, int] = {}
    for voice in voices:
        count = seen_voice_ids.get(voice["id"], 0) + 1
        seen_voice_ids[voice["id"]] = count
        if count > 1:
            voice["id"] = f"{voice['id']}-{count}"
    manual_voice_refs = {
        "talmud-chullin-91a": ["Genesis 32:24–25", "Genesis 32:25"],
        "rashi-and-ramban-on-genesis-32-25": ["Genesis 32:24–25", "Genesis 32:25"],
    }
    for voice in voices:
        refs = voice.pop("_refs", []) + manual_voice_refs.get(voice["id"], [])
        if refs:
            for passage_id in link_references(passages, refs):
                if passage_id not in voice["passageIds"]:
                    voice["passageIds"].append(passage_id)

    parallels.extend(extra_parallels())
    for parallel in parallels:
        refs = parallel.pop("_refs", [])
        parallel["passageIds"] = link_references(passages, refs)

    locations = []
    for source in LOCATIONS:
        location = dict(source)
        refs = location.pop("_refs")
        keywords = location.pop("_keywords")
        books = location.pop("_books", [])
        ids = link_references(passages, refs)
        for passage in passages:
            hit = passage["book"] in books or any(keyword_hit(passage, keyword) for keyword in keywords)
            if hit and passage["id"] not in ids:
                ids.append(passage["id"])
        location["passageIds"] = ids
        locations.append(location)

    by_passage_bridges: dict[str, list[str]] = {passage["id"]: [] for passage in passages}
    by_passage_parallels: dict[str, list[str]] = {passage["id"]: [] for passage in passages}
    by_passage_locations: dict[str, list[str]] = {passage["id"]: [] for passage in passages}
    by_passage_voices: dict[str, list[str]] = {passage["id"]: [] for passage in passages}
    for bridge in bridges:
        for passage_id in bridge["passageIds"]:
            by_passage_bridges[passage_id].append(bridge["id"])
    for parallel in parallels:
        for passage_id in parallel["passageIds"]:
            by_passage_parallels[passage_id].append(parallel["id"])
    for location in locations:
        for passage_id in location["passageIds"]:
            by_passage_locations[passage_id].append(location["id"])
    for voice in voices:
        for passage_id in voice["passageIds"]:
            if voice["id"] not in by_passage_voices[passage_id]:
                by_passage_voices[passage_id].append(voice["id"])

    for passage in passages:
        passage["wordBridgeIds"] = by_passage_bridges[passage["id"]]
        passage["parallelIds"] = by_passage_parallels[passage["id"]]
        passage["locationIds"] = by_passage_locations[passage["id"]]
        passage["rabbinicIds"] = by_passage_voices[passage["id"]]
        passage.pop("_parsed", None)

    for topic in topics:
        if not topic["summary"]:
            topic["summary"] = topic["title"]

    missing = []
    for bridge in bridges:
        if not bridge["passageIds"]:
            missing.append(f"bridge {bridge['id']}")
    for parallel in parallels:
        if not parallel["passageIds"]:
            missing.append(f"parallel {parallel['id']}")
    for location in locations:
        if location["id"] != "ophir" and not location["passageIds"]:
            missing.append(f"location {location['id']}")
    if missing:
        raise SystemExit("Unlinked records:\n" + "\n".join(missing))

    chullin = next(voice for voice in voices if "Chullin 91a" in voice["citation"] or voice["id"].endswith("chullin-91a"))
    if "small jars" not in chullin["summary"] and "small pitchers" not in chullin["summary"]:
        raise SystemExit("Chullin card lost the flagship wording")

    study = {
        "$schema": "../schema/study.schema.json",
        "id": "solomon-4-prosperity",
        "title": "Prosperity and Abundance",
        "series": "Solomon Series",
        "studyNumber": 4,
        "edition": "Flagship Edition",
        "subtitle": "From Abraham and Solomon to the New Covenant",
        "language": "en-AU",
        "scriptureTranslation": "NASB 2020",
        "copyrightNotice": COPYRIGHT,
        "provenance": (
            "Compiled from the Flagship Edition of Solomon Series, Study 4, prepared by Scripture Scholar "
            "for Pastor Tinashe Sydney, Seven Streams International Church, Canberra, December 2026. "
            "Scripture text is the NASB 2020 printed in that edition. "
            "Further primary cards named for this app were checked on Sefaria on 19 December 2026: "
            "Yerushalmi Shekalim 1:4, Rashi on Exodus 30:13, Bava Batra 10a, Vayikra Rabbah 34:8, "
            "Niddah 70b, Beitzah 16a, and Bava Metzia 42a. "
            "Scroll cards cite the Damascus Document, the Community Rule, Ben Sira, and Josephus."
        ),
        "summary": (
            "Prosperity did not begin with Solomon. It began with a blessing God spoke to Abram, "
            "passed on through Isaac and Jacob, taught in Deuteronomy, pictured in Solomon, "
            "and opened to the nations in the Gospels and in Paul."
        ),
        "topics": topics,
        "wordBridges": bridges,
        "rabbinicVoices": voices,
        "ancientParallels": parallels,
        "locations": locations,
        "bibliography": [
            "Bereishit Rabbah 64:3 and 64:6, Kohelet Rabbah 5:18 (The Sefaria Midrash Rabbah, 2022).",
            "Babylonian Talmud, Shabbat 119a, Ketubot 50a, Bava Batra 9a and 11a (William Davidson Edition, Sefaria).",
            "Onkelos Deuteronomy 8:18 (Metsudah Chumash, Metsudah Publications, 2009, Sefaria).",
            "Maimonides, Mishneh Torah, Gifts to the Poor 7:5, 10:1–2, 10:7 (Eliyahu Touger, Moznaim Publishing, Sefaria).",
            "Flavius Josephus, Antiquities of the Jews 8.2.1–2 (William Whiston).",
            "Septuagint (Rahlfs/Swete): Genesis 24:40, Genesis 33:11, Deuteronomy 8:18, Psalm 1:3, Proverbs 10:22, Proverbs 11:24.",
            "Talmud, Chullin 91a (William Davidson Edition). Rashi on Genesis 32:25 and Ramban on Genesis 32:25.",
            "Rashi on Genesis 12:2, 13:2, 26:12, 26:13, 30:30, 30:43 and 33:11.",
            "Genesis Rabbah 39:11, 59:6 and 64:7. Leviticus Rabbah 34:9, and Vayikra Rabbah 34:8 checked for this app.",
            "Bava Metzia 59a and Bava Metzia 42a, Taanit 9a, Shabbat 119a, Berakhot 35b, Ketubot 66b, Bava Batra 9b and 10a.",
            "Pirkei Avot 2:7, 3:17, 4:1, 4:9 and 5:13.",
            "Midrash Tanchuma, Re'eh 18 and Mishpatim 8. Sanhedrin 110a.",
            "Ramban on Deuteronomy 8:18. Onkelos on Genesis 13:2, Deuteronomy 8:18 and 28:11. Targum Jonathan on Deuteronomy 28:12.",
            "Rashi on Proverbs 3:9, 10:22, 11:24 and 11:25, Malachi 3:10 and Psalms 23:1.",
            "Jerusalem Talmud Shekalim 1:4 (Guggenheimer) and Rashi on Exodus 30:13 (Rosenbaum and Silbermann), on the fiery half-shekel.",
            "Niddah 70b and Beitzah 16a (William Davidson Edition).",
            "Damascus Document (CD) 4:15–18. Community Rule (1QS) 6:18–23. Ben Sira 31.",
            "The flagship edition also lists modern works by E. W. Kenyon, Kenneth E. Hagin, Kenneth and Gloria Copeland, Leroy Thompson, Jesse Duplantis, Pastor Chris Oyakhilome, David Oyedepo, and George Müller. Those books are not quoted at length in this open-source app.",
        ],
    }
    return study


def source_from_args(argv: list[str]) -> Path:
    positional: list[str] = []
    skip = False
    for arg in argv[1:]:
        if skip:
            skip = False
            continue
        if arg == "--dest":
            skip = True
            continue
        positional.append(arg)
    return Path(positional[0]) if positional else DEFAULT_SOURCE


def destination_from_args(argv: list[str]) -> Path:
    if "--dest" in argv:
        index = argv.index("--dest")
        if index + 1 >= len(argv):
            raise SystemExit("--dest needs a path")
        return Path(argv[index + 1])
    return STAGING


def refuse_canonical_overwrite(dest: Path) -> None:
    resolved = dest.resolve()
    studies = CANONICAL_STUDIES.resolve()
    if resolved == studies or studies in resolved.parents:
        raise SystemExit(
            "Refusing to write legacy JSON into data/studies. "
            "The canonical studies are OSF v1 and this compiler still emits the legacy shape."
        )


def atomic_write(dest: Path, study: dict) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    temporary = dest.with_suffix(dest.suffix + ".tmp")
    temporary.write_text(json.dumps(study, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, dest)


def main() -> None:
    global SOURCE
    dest = destination_from_args(sys.argv)
    refuse_canonical_overwrite(dest)
    SOURCE = source_from_args(sys.argv)
    study = build()
    passages = [passage for topic in study["topics"] for passage in topic["passages"]]
    print(f"topics {len(study['topics'])}")
    print(f"passages {len(passages)}")
    print(f"bridges {len(study['wordBridges'])}")
    print(f"voices {len(study['rabbinicVoices'])}")
    print(f"parallels {len(study['ancientParallels'])}")
    print(f"locations {len(study['locations'])}")
    gen12 = next(p for p in passages if p["reference"] == "Genesis 12:1–3")
    assert "I will bless you" in gen12["text"]
    assert "bridge-berakah-eulogia" in gen12["wordBridgeIds"]
    deut = next(p for p in passages if p["reference"] == "Deuteronomy 8:11–18")
    assert "power to make wealth" in deut["text"]
    assert "bridge-chayil-dynamis" in deut["wordBridgeIds"]
    phil = next(p for p in passages if p["reference"].startswith("Philippians 4:14"))
    assert "bridge-pleroo" in phil["wordBridgeIds"]
    assert "philippi" in phil["locationIds"]
    ophir = next(loc for loc in study["locations"] if loc["id"] == "ophir")
    assert ophir["pinned"] is False and ophir["passageIds"]
    atomic_write(dest, study)
    print(f"wrote staging {dest}")
    print("sanity checks passed")


if __name__ == "__main__":
    main()
