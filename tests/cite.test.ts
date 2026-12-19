import { expect, test } from "vitest";
import { citeBibtex, citeCsl, citeMarkdown, shareableStudyUrl } from "../src/lib/cite";
import type { Study } from "../src/types";

const study = {
  id: "ext:abcdefabcdef:external-test",
  originalId: "external-test",
  origin: "remote",
  sourceUrl: "https://example.org/study.osf.json",
  sourceHost: "example.org",
  title: "External OSF Study",
  language: "en",
  contentHash: `sha256:${"ab".repeat(32)}`,
  series: "Examples",
  studyNumber: 1,
  edition: "OSF v1",
  subtitle: "",
  scriptureTranslation: "ASV",
  copyrightNotice: "Public domain.",
  provenance: "",
  summary: "",
  topics: [],
  wordBridges: [],
  rabbinicVoices: [],
  ancientParallels: [],
  locations: [],
  bibliography: [],
} satisfies Study;

test("citations carry the content hash and the share link pins a remote study", () => {
  const share = shareableStudyUrl("https://explorer.example/", study, "#passage=luke-1-32-33");
  const parsed = new URL(share);
  expect(parsed.searchParams.get("study")).toBe(study.sourceUrl);
  expect(parsed.searchParams.get("sha256")).toBe("ab".repeat(32));
  expect(parsed.hash).toContain("passage=luke-1-32-33");

  const csl = JSON.parse(citeCsl(study, share)) as Array<{ note: string; title: string }>;
  expect(csl[0]?.title).toBe(study.title);
  expect(csl[0]?.note).toContain(study.contentHash);

  const bibtex = citeBibtex(study, share);
  expect(bibtex.startsWith("@misc{external-test,")).toBe(true);
  expect(bibtex).toContain(`note = {content_hash: ${study.contentHash}}`);

  expect(citeMarkdown(study, share)).toContain(`content_hash: \`${study.contentHash}\``);
});
