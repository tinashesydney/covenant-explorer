import { useRef, useState } from "react";
import { copy } from "../copy";
import { copyText } from "../lib/clipboard";
import { VALIDATION_ROW_CAP, type StudyIssue } from "../lib/osf";

function reportText(issues: StudyIssue[], totalIssues: number): string {
  const lines = [
    "OSF validation report",
    "Pointer\tLine\tColumn\tMessage\tExpected",
    ...issues.map(
      (issue) =>
        `${issue.pointer}\t${issue.line ?? ""}\t${issue.column ?? ""}\t${issue.message}\t${issue.expected ?? ""}`,
    ),
  ];
  if (totalIssues > issues.length) lines.push(`Showing ${issues.length} of ${totalIssues} issues.`);
  return lines.join("\n");
}

export function ValidationPanel({ issues, totalIssues }: { issues: StudyIssue[]; totalIssues: number }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState("");
  const shown = issues.slice(0, VALIDATION_ROW_CAP);
  const total = Math.max(totalIssues, issues.length);
  return (
    <section className="validation-panel" aria-label={copy.validationTitle}>
      <div className="validation-head">
        <h2>{copy.validationTitle}</h2>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => {
            void copyText(reportText(shown, total)).then((ok) => {
              setStatus(ok ? copy.reportCopied : copy.copyFailed);
              buttonRef.current?.focus();
            });
          }}
        >
          {copy.copyReport}
        </button>
      </div>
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
              <th scope="col">Expected</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((issue, index) => (
              <tr key={`${issue.pointer}-${index}`}>
                <td>
                  <code>{issue.pointer}</code>
                </td>
                <td>{issue.line ?? "–"}</td>
                <td>{issue.column ?? "–"}</td>
                <td>{issue.message}</td>
                <td>{issue.expected ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
