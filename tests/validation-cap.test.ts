import { expect, test } from "vitest";
import { loadStudy, VALIDATION_ROW_CAP } from "../src/lib/osf";

function documentWithBrokenPassages(count: number): string {
  const passages = Array.from({ length: count }, (_, index) => ({
    id: `p-${index}`,
    reference: `John 1:${index + 1}`,
    book: "John",
    text: index,
  }));
  return JSON.stringify({
    osf_version: "1.0",
    id: "broken-passages",
    title: "Broken passages",
    sources: [],
    evidence: {
      verifier: "scripture-verify",
      verifier_version: "2.0.0",
      dimensions: {
        reference_exists: "pass",
        quotation_match: "pass",
        lexical_occurrence: "pass",
        permissions_status: "pass",
        source_availability: "available",
      },
    },
    rights: { scripture_translation: "ASV", copyright_notice: "Public domain." },
    passages,
    word_studies: [],
    rabbinic_notes: [],
    content_hash: `sha256:${"ab".repeat(32)}`,
  });
}

test.each([49, 50, 51, 500])("validation reports %i errors and locates at most the displayed rows", async (count) => {
  const result = await loadStudy(documentWithBrokenPassages(count), "local");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.totalIssues).toBe(count);
  expect(result.issues).toHaveLength(Math.min(count, VALIDATION_ROW_CAP));
  expect(result.issues.every((issue) => issue.line != null && issue.column != null)).toBe(true);
  expect(result.issues[0]?.pointer).toBe("/passages/0/text");
});
