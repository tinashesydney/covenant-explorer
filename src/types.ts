export type ChainRole = "hebrew" | "septuagint" | "new-testament" | "aramaic";

export type RelationshipType =
  | "lexical_root"
  | "canonical_allusion"
  | "thematic_echo"
  | "exact_quotation"
  | "textual_variant"
  | "editorial_interpretation";

export interface ChainStep {
  role: ChainRole;
  term: string;
  script: string;
  transliteration: string;
  strong: string;
  gloss: string;
  references: string[];
}

export interface WordBridge {
  id: string;
  title: string;
  summary: string;
  relationshipType: RelationshipType;
  keywords: string[];
  steps: ChainStep[];
  passageIds: string[];
}

export interface SourceLink {
  label: string;
  url: string;
}

export interface RabbinicVoice {
  id: string;
  heading: string;
  citation: string;
  work: string;
  edition: string;
  summary: string;
  sefariaUrl: string;
  links: SourceLink[];
  passageIds: string[];
  topicIds: string[];
}

export interface AncientParallel {
  id: string;
  title: string;
  citation: string;
  tradition: string;
  dateLabel: string;
  summary: string;
  explanation: string;
  sourceUrl: string;
  passageIds: string[];
  locationIds: string[];
}

export interface Location {
  id: string;
  ancientName: string;
  modernName: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  pinned: boolean;
  identification: string;
  role: string;
  passageIds: string[];
}

export interface Passage {
  id: string;
  topicId: string;
  reference: string;
  book: string;
  translation: string;
  title: string;
  lead: string;
  text: string;
  themes: string[];
  locationIds: string[];
  wordBridgeIds: string[];
  rabbinicIds: string[];
  parallelIds: string[];
}

export interface Topic {
  id: string;
  number: string;
  title: string;
  summary: string;
  themes: string[];
  passages: Passage[];
}

export type IntegrityStatus = "self-consistent" | "pin-verified" | "unverified";

export type StudyOrigin = "builtin" | "remote" | "local";

export interface StudyEvidence {
  verifier: string;
  verifierVersion?: string;
  verifier_version?: string;
  verifiedAt?: string;
  dimensions: Record<string, string>;
}

export interface Study {
  id: string;
  originalId?: string;
  origin?: StudyOrigin;
  sourceUrl?: string;
  sourceHost?: string;
  /** True when the study bytes were carried in `#osf-gz=`. */
  embedded?: boolean;
  /** Gzip base64url payload that reopens an embedded study after it is reselected. */
  osfGz?: string;
  /** `rights.license` from the OSF document. Separate from the application MIT licence. */
  rightsLicense?: string;
  /** `rights.publisher_profile` from the OSF document. */
  publisherProfile?: string;
  /** External studies use the verified rabbinic label only when evidence is fully checked. */
  rabbinicVerified?: boolean;
  osfVersion?: string;
  contentHash?: string;
  integrity?: IntegrityStatus;
  evidence?: StudyEvidence;
  title: string;
  series: string;
  studyNumber: number;
  edition: string;
  subtitle: string;
  language: string;
  scriptureTranslation: string;
  copyrightNotice: string;
  provenance: string;
  summary: string;
  topics: Topic[];
  wordBridges: WordBridge[];
  rabbinicVoices: RabbinicVoice[];
  ancientParallels: AncientParallel[];
  locations: Location[];
  bibliography: string[];
}
