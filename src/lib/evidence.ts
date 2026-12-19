import type { Study } from "../types";

export const EVIDENCE_DIMENSIONS = [
  ["reference_exists", "Reference exists"],
  ["quotation_match", "Quotation match"],
  ["lexical_occurrence", "Lexical occurrence"],
  ["permissions_status", "Permissions"],
  ["source_availability", "Source availability"],
] as const;

const SUCCESS_STATUSES = new Set(["pass", "available", "offline_snapshot"]);
const FAILED_STATUSES = new Set(["fail", "unavailable"]);

export type EvidenceTone = "checked" | "incomplete" | "failed" | "missing";

export interface DimensionStatus {
  key: string;
  label: string;
  status: string;
}

export function dimensionStatuses(study: Study): DimensionStatus[] {
  const dimensions = study.evidence?.dimensions ?? {};
  return EVIDENCE_DIMENSIONS.map(([key, label]) => ({
    key,
    label,
    status: dimensions[key] || "missing",
  }));
}

export function evidenceTone(study: Study): EvidenceTone {
  if (!study.evidence?.verifier || !study.evidence.dimensions) return "missing";
  const statuses = dimensionStatuses(study).map((item) => item.status);
  if (statuses.some((status) => status === "missing" || status === "")) return "missing";
  if (statuses.some((status) => FAILED_STATUSES.has(status))) return "failed";
  if (statuses.some((status) => !SUCCESS_STATUSES.has(status))) return "incomplete";
  return "checked";
}

export function evidenceHeadline(study: Study): string {
  const tone = evidenceTone(study);
  if ((study.origin === "remote" || study.origin === "local") && tone === "checked") {
    return "Evidence: claimed by file";
  }
  switch (tone) {
    case "missing":
      return "Evidence: missing";
    case "failed":
      return "Evidence: failed";
    case "incomplete":
      return "Evidence: not checked";
    case "checked":
      return "Evidence: checked";
  }
}

export function integrityLabel(study: Study): string {
  if (study.integrity === "pin-verified") return "Integrity: pin verified";
  if (study.integrity === "self-consistent") return "Integrity: self-consistent";
  return "Integrity: unverified";
}

export function formatDimensionStatus(status: string): string {
  return status.replaceAll("_", " ");
}
