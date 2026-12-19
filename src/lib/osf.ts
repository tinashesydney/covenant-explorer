import type {
  AncientParallel,
  ChainRole,
  Location,
  Passage,
  RabbinicVoice,
  RelationshipType,
  Study,
  Topic,
  WordBridge,
} from "../types";

export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  lexical_root: "Lexical root",
  canonical_allusion: "Canonical allusion",
  thematic_echo: "Thematic echo",
  exact_quotation: "Exact quotation",
  textual_variant: "Textual variant",
  editorial_interpretation: "Editorial interpretation",
};

const VALID_RELATIONSHIPS = new Set<string>(Object.keys(RELATIONSHIP_LABELS));

function asRelationship(raw: unknown): RelationshipType {
  if (typeof raw === "string" && VALID_RELATIONSHIPS.has(raw)) {
    return raw as RelationshipType;
  }
  return "lexical_root";
}

function asRole(raw: unknown): ChainRole {
  if (raw === "hebrew" || raw === "septuagint" || raw === "new-testament" || raw === "aramaic") {
    return raw;
  }
  return "hebrew";
}

export function isOsfV1(data: unknown): data is Record<string, unknown> {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  return obj.osf_version === "1.0" && Array.isArray(obj.passages);
}

/**
 * Normalize either a pure OSF v1 JSON document (snake_case) or a hybrid Study JSON
 * into Covenant Explorer's Study model.
 */
export function parseStudyPayload(raw: unknown): Study {
  if (!raw || typeof raw !== "object") {
    throw new Error("Study payload must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;

  if (!isOsfV1(obj)) {
    // Legacy study format fallback
    const legacy = obj as unknown as Study;
    return {
      ...legacy,
      wordBridges: (legacy.wordBridges || []).map((wb) => ({
        ...wb,
        relationshipType: asRelationship(wb.relationshipType),
      })),
    };
  }

  const rights = (obj.rights && typeof obj.rights === "object" ? obj.rights : {}) as Record<string, unknown>;
  const evidenceRaw = (obj.evidence && typeof obj.evidence === "object" ? obj.evidence : null) as Record<string, unknown> | null;

  const rawPassages = Array.isArray(obj.passages) ? (obj.passages as Record<string, unknown>[]) : [];
  const passages: Passage[] = rawPassages.map((p, idx) => ({
    id: String(p.id ?? `p-${idx + 1}`),
    topicId: String(p.topic_id ?? p.topicId ?? "study-passages"),
    reference: String(p.reference ?? ""),
    book: String(p.book ?? "Scripture"),
    translation: String(p.translation ?? rights.scripture_translation ?? "Public Domain"),
    title: String(p.title ?? p.reference ?? `Passage ${idx + 1}`),
    lead: String(p.lead ?? ""),
    text: String(p.text ?? ""),
    themes: Array.isArray(p.themes) ? p.themes.map(String) : [],
    locationIds: Array.isArray(p.location_ids)
      ? p.location_ids.map(String)
      : Array.isArray(p.locationIds)
        ? p.locationIds.map(String)
        : [],
    wordBridgeIds: Array.isArray(p.word_bridge_ids)
      ? p.word_bridge_ids.map(String)
      : Array.isArray(p.wordBridgeIds)
        ? p.wordBridgeIds.map(String)
        : [],
    rabbinicIds: Array.isArray(p.rabbinic_ids)
      ? p.rabbinic_ids.map(String)
      : Array.isArray(p.rabbinicIds)
        ? p.rabbinicIds.map(String)
        : [],
    parallelIds: Array.isArray(p.parallel_ids)
      ? p.parallel_ids.map(String)
      : Array.isArray(p.parallelIds)
        ? p.parallelIds.map(String)
        : [],
  }));

  // Group passages into topics
  const rawTopics = Array.isArray(obj.topics) ? (obj.topics as Record<string, unknown>[]) : [];
  let topics: Topic[];
  if (rawTopics.length > 0) {
    topics = rawTopics.map((t, idx) => {
      const id = String(t.id ?? `topic-${idx + 1}`);
      const matched = passages.filter((p) => p.topicId === id);
      return {
        id,
        number: String(t.number ?? String(idx + 1).padStart(2, "0")),
        title: String(t.title ?? `Section ${idx + 1}`),
        summary: String(t.summary ?? ""),
        themes: Array.isArray(t.themes) ? t.themes.map(String) : [],
        passages: matched,
      };
    });
    const assigned = new Set(topics.flatMap((t) => t.passages.map((p) => p.id)));
    const unassigned = passages.filter((p) => !assigned.has(p.id));
    if (unassigned.length > 0) {
      topics[0].passages.push(...unassigned);
    }
  } else {
    topics = [
      {
        id: "study-passages",
        number: "01",
        title: String(obj.title ?? "Study Passages"),
        summary: String(obj.summary ?? ""),
        themes: [],
        passages,
      },
    ];
  }

  const rawWords = Array.isArray(obj.word_studies)
    ? (obj.word_studies as Record<string, unknown>[])
    : Array.isArray(obj.wordBridges)
      ? (obj.wordBridges as Record<string, unknown>[])
      : [];

  const wordBridges: WordBridge[] = rawWords.map((w, idx) => ({
    id: String(w.id ?? `wb-${idx + 1}`),
    title: String(w.title ?? ""),
    summary: String(w.summary ?? ""),
    relationshipType: asRelationship(w.relationship_type ?? w.relationshipType),
    keywords: Array.isArray(w.keywords) ? w.keywords.map(String) : [],
    passageIds: Array.isArray(w.passage_ids)
      ? w.passage_ids.map(String)
      : Array.isArray(w.passageIds)
        ? w.passageIds.map(String)
        : [],
    steps: Array.isArray(w.steps)
      ? (w.steps as Record<string, unknown>[]).map((s) => ({
          role: asRole(s.role),
          term: String(s.term ?? ""),
          script: String(s.script ?? ""),
          transliteration: String(s.transliteration ?? s.term ?? ""),
          strong: String(s.strong ?? ""),
          gloss: String(s.gloss ?? ""),
          references: Array.isArray(s.references) ? s.references.map(String) : [],
        }))
      : [],
  }));

  const rawRabbinic = Array.isArray(obj.rabbinic_notes)
    ? (obj.rabbinic_notes as Record<string, unknown>[])
    : Array.isArray(obj.rabbinicVoices)
      ? (obj.rabbinicVoices as Record<string, unknown>[])
      : [];

  const rabbinicVoices: RabbinicVoice[] = rawRabbinic.map((r, idx) => ({
    id: String(r.id ?? `rv-${idx + 1}`),
    heading: String(r.heading ?? r.citation ?? ""),
    citation: String(r.citation ?? ""),
    work: String(r.work ?? ""),
    edition: String(r.edition ?? ""),
    summary: String(r.summary ?? ""),
    sefariaUrl: String(r.sefaria_url ?? r.sefariaUrl ?? ""),
    links: Array.isArray(r.links)
      ? (r.links as Record<string, unknown>[]).map((l) => ({
          label: String(l.label ?? "Source"),
          url: String(l.url ?? ""),
        }))
      : [],
    passageIds: Array.isArray(r.passage_ids)
      ? r.passage_ids.map(String)
      : Array.isArray(r.passageIds)
        ? r.passageIds.map(String)
        : [],
    topicIds: Array.isArray(r.topic_ids)
      ? r.topic_ids.map(String)
      : Array.isArray(r.topicIds)
        ? r.topicIds.map(String)
        : [],
  }));

  const rawParallels = Array.isArray(obj.ancient_parallels)
    ? (obj.ancient_parallels as Record<string, unknown>[])
    : Array.isArray(obj.ancientParallels)
      ? (obj.ancientParallels as Record<string, unknown>[])
      : [];

  const ancientParallels: AncientParallel[] = rawParallels.map((ap, idx) => ({
    id: String(ap.id ?? `ap-${idx + 1}`),
    title: String(ap.title ?? ""),
    citation: String(ap.citation ?? ""),
    tradition: String(ap.tradition ?? ""),
    dateLabel: String(ap.date_label ?? ap.dateLabel ?? ""),
    summary: String(ap.summary ?? ""),
    explanation: String(ap.explanation ?? ""),
    sourceUrl: String(ap.source_url ?? ap.sourceUrl ?? ""),
    passageIds: Array.isArray(ap.passage_ids)
      ? ap.passage_ids.map(String)
      : Array.isArray(ap.passageIds)
        ? ap.passageIds.map(String)
        : [],
    locationIds: Array.isArray(ap.location_ids)
      ? ap.location_ids.map(String)
      : Array.isArray(ap.locationIds)
        ? ap.locationIds.map(String)
        : [],
  }));

  const rawLocations = Array.isArray(obj.locations) ? (obj.locations as Record<string, unknown>[]) : [];
  const locations: Location[] = rawLocations.map((loc, idx) => ({
    id: String(loc.id ?? `loc-${idx + 1}`),
    ancientName: String(loc.ancient_name ?? loc.ancientName ?? ""),
    modernName: String(loc.modern_name ?? loc.modernName ?? ""),
    country: String(loc.country ?? ""),
    latitude: typeof loc.latitude === "number" ? loc.latitude : null,
    longitude: typeof loc.longitude === "number" ? loc.longitude : null,
    pinned: Boolean(loc.pinned ?? (typeof loc.latitude === "number" && typeof loc.longitude === "number")),
    identification: String(loc.identification ?? "Identified"),
    role: String(loc.role ?? ""),
    passageIds: Array.isArray(loc.passage_ids)
      ? loc.passage_ids.map(String)
      : Array.isArray(loc.passageIds)
        ? loc.passageIds.map(String)
        : [],
  }));

  // Ensure bidirectional passage links for OSF v1 files that only specify passage_ids on word_studies/rabbinic_notes
  const passageMap = new Map(passages.map((p) => [p.id, p]));
  for (const wb of wordBridges) {
    for (const pid of wb.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.wordBridgeIds.includes(wb.id)) p.wordBridgeIds.push(wb.id);
    }
  }
  for (const rv of rabbinicVoices) {
    for (const pid of rv.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.rabbinicIds.includes(rv.id)) p.rabbinicIds.push(rv.id);
    }
  }
  for (const ap of ancientParallels) {
    for (const pid of ap.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.parallelIds.includes(ap.id)) p.parallelIds.push(ap.id);
    }
  }
  for (const loc of locations) {
    for (const pid of loc.passageIds) {
      const p = passageMap.get(pid);
      if (p && !p.locationIds.includes(loc.id)) p.locationIds.push(loc.id);
    }
  }

  return {
    id: String(obj.id ?? "custom-study"),
    osfVersion: String(obj.osf_version ?? "1.0"),
    contentHash: typeof obj.content_hash === "string" ? obj.content_hash : undefined,
    evidence: evidenceRaw
      ? {
          verifier: String(evidenceRaw.verifier ?? "scripture-verify"),
          verifierVersion: String(evidenceRaw.verifier_version ?? "2.0.0"),
          verifiedAt: typeof evidenceRaw.verified_at === "string" ? evidenceRaw.verified_at : undefined,
          dimensions:
            evidenceRaw.dimensions && typeof evidenceRaw.dimensions === "object"
              ? (evidenceRaw.dimensions as Record<string, string>)
              : {},
        }
      : undefined,
    title: String(obj.title ?? "Untitled OSF Study"),
    series: String(obj.series ?? "Open Study Format"),
    studyNumber: Number(obj.study_number ?? obj.studyNumber ?? 1),
    edition: String(obj.edition ?? "OSF v1"),
    subtitle: String(obj.subtitle ?? obj.summary ?? ""),
    language: String(obj.language ?? "en"),
    scriptureTranslation: String(rights.scripture_translation ?? obj.scriptureTranslation ?? "Public Domain"),
    copyrightNotice: String(rights.copyright_notice ?? obj.copyrightNotice ?? ""),
    provenance: String(rights.provenance ?? obj.provenance ?? "Loaded as Open Study Format (OSF v1) JSON."),
    summary: String(obj.summary ?? ""),
    topics,
    wordBridges,
    rabbinicVoices,
    ancientParallels,
    locations,
    bibliography: Array.isArray(obj.bibliography) ? obj.bibliography.map(String) : [],
  };
}

/**
 * Validate external ?study= URLs strictly: HTTPS only, no private/loopback/metadata hosts.
 */
export function validateStudyUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid study URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("External study URLs must use https://.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    /^10./.test(host) ||
    /^192.168./.test(host) ||
    /^169.254./.test(host) ||
    /^172.(1[6-9]|2d|3[0-1])./.test(host)
  ) {
    throw new Error("Private or loopback study URLs are not permitted.");
  }
  return parsed;
}

const MAX_REMOTE_BYTES = 5_000_000;

export async function fetchStudyFromUrl(rawUrl: string): Promise<Study> {
  const url = validateStudyUrl(rawUrl);
  const response = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Could not load study (${response.status} ${response.statusText}).`);
  }
  const text = await response.text();
  if (text.length > MAX_REMOTE_BYTES) {
    throw new Error("Remote OSF study exceeds the 5 MB safety limit.");
  }
  const parsed = JSON.parse(text);
  return parseStudyPayload(parsed);
}
