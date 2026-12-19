import { useRef, useState } from "react";
import { copy } from "../copy";
import { copyText } from "../lib/clipboard";
import { VALIDATION_ROW_CAP, type StudyIssue } from "../lib/osf";

/** POSIX single quotes, including names with spaces, apostrophes, and non-ASCII characters. */
export function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Command an author can paste to reproduce the check. The filename is quoted, not rewritten. */
export function verifyCommand(fileName: string): string {
  const name = fileName.trim() || "study.osf.json";
  return `scripture-verify osf validate ${shellSingleQuote(name)} --verify-hash`;
}

/** Plain-language reading of an Ajv, semantic, or hash failure. */
export function explainIssue(issue: StudyIssue): string {
  if (issue.code === "SV604") {
    return "This id is already used in the study. Passage, topic, source, word, voice, parallel, location, and the study id share one namespace. Give this entry its own id.";
  }
  if (issue.code === "SV603") {
    return "This reference points at the wrong collection. A passage link has to name a passage, a word-bridge link has to name a word study, and the same rule applies to the other collections.";
  }
  if (issue.code === "SV605" && /nest/i.test(issue.message)) {
    return "This document nests more than 32 levels. It was rejected before parsing so the page would not freeze.";
  }
  if (issue.code === "SV605" && /surrogate/i.test(issue.message)) {
    return "This text contains a lone UTF-16 surrogate. It is not portable JSON. Replace it with a well-formed character.";
  }
  if (issue.code === "SV605" && /non-finite|infinity/i.test(issue.message)) {
    return "This number is not finite. Other readers will not agree on its value.";
  }
  if (issue.code === "SV605") {
    return "This number is outside the portable range of ±(2^53 − 1). Other readers will not agree on its value. Use a smaller whole number.";
  }
  if (issue.code === "SV602" && /missing/i.test(issue.message)) {
    return "This study has no content hash, so nobody can check that the file is still the one that was exported.";
  }
  if (issue.code === "SV602") {
    return "The content hash does not match the study bytes. The file is not the document that hash was computed for.";
  }
  if (issue.code === "SV607" || issue.code === "NFC") {
    return "This text is not Unicode NFC. Normalise it so the hash and search stay stable. The study can still open.";
  }
  if (issue.code === "SV601") {
    if (/missing required/i.test(issue.message)) return "A required field is missing. Add it, then check the file again.";
    if (/content_hash/i.test(issue.message)) {
      return "The content hash has to look like sha256: followed by 64 lowercase hex characters.";
    }
    if (/Unknown language role/i.test(issue.message)) {
      return "The language role has to be hebrew, septuagint, new-testament, or aramaic.";
    }
    if (/Unknown relationship/i.test(issue.message)) {
      return "The relationship has to be one of the six OSF relationship types.";
    }
    if (/Unsupported OSF version/i.test(issue.message)) return "This app reads OSF v1 (1.0) only.";
    return `This part of the file does not match OSF v1. ${issue.message}`;
  }
  return issue.message;
}

function reportText(issues: StudyIssue[], totalIssues: number, command: string): string {
  const lines = [
    "OSF validation report",
    command,
    "Pointer\tLine\tColumn\tMessage\tExplanation\tSnippet\tExpected",
    ...issues.map(
      (issue) =>
        `${issue.pointer}\t${issue.line ?? ""}\t${issue.column ?? ""}\t${issue.message}\t${explainIssue(issue)}\t${issue.snippet ?? ""}\t${issue.expected ?? ""}`,
    ),
  ];
  if (totalIssues > issues.length) lines.push(`Showing ${issues.length} of ${totalIssues} issues.`);
  return lines.join("\n");
}

export function ValidationPanel({
  issues,
  totalIssues,
  fileName = "study.osf.json",
}: {
  issues: StudyIssue[];
  totalIssues: number;
  fileName?: string;
}) {
  const reportButtonRef = useRef<HTMLButtonElement>(null);
  const commandButtonRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState("");
  const shown = issues.slice(0, VALIDATION_ROW_CAP);
  const total = Math.max(totalIssues, issues.length);
  const command = verifyCommand(fileName);
  return (
    <section className="validation-panel" aria-label={copy.validationTitle}>
      <div className="validation-head">
        <h2>{copy.validationTitle}</h2>
        <button
          ref={reportButtonRef}
          type="button"
          onClick={() => {
            void copyText(reportText(shown, total, command)).then((ok) => {
              setStatus(ok ? copy.reportCopied : copy.copyFailed);
              reportButtonRef.current?.focus();
            });
          }}
        >
          {copy.copyReport}
        </button>
      </div>
      <p className="validation-command">
        <code>{command}</code>
        <button
          ref={commandButtonRef}
          type="button"
          onClick={() => {
            void copyText(command).then((ok) => {
              setStatus(ok ? copy.commandCopied : copy.copyFailed);
              commandButtonRef.current?.focus();
            });
          }}
        >
          {copy.copyCommand}
        </button>
      </p>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
      <p>
        {total > shown.length
          ? `Showing ${shown.length} of ${total} checks.`
          : `${total} ${total === 1 ? "check" : "checks"}.`}
      </p>
      <div className="validation-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">JSON Pointer</th>
              <th scope="col">Line</th>
              <th scope="col">Column</th>
              <th scope="col">Message</th>
              <th scope="col">In plain language</th>
              <th scope="col">Snippet</th>
              <th scope="col">Expected</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((issue, index) => (
              <tr key={`${issue.pointer}-${issue.code ?? ""}-${index}`}>
                <td>
                  <code>{issue.pointer}</code>
                </td>
                <td>{issue.line ?? "–"}</td>
                <td>{issue.column ?? "–"}</td>
                <td>{issue.message}</td>
                <td>{explainIssue(issue)}</td>
                <td>
                  <code>{issue.snippet || "–"}</code>
                </td>
                <td>{issue.expected ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
