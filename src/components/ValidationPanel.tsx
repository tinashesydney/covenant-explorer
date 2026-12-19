import { useState } from "react";
import { copy } from "../copy";
import type { StudyIssue } from "../lib/osf";

const ROW_CAP = 50;

function reportText(issues: StudyIssue[]): string {
  const shown = issues.slice(0, ROW_CAP);
  const lines = [
    "OSF validation report",
    "Pointer\tLine\tColumn\tMessage\tExpected",
    ...shown.map(
      (issue) =>
        `${issue.pointer}\t${issue.line ?? ""}\t${issue.column ?? ""}\t${issue.message}\t${issue.expected ?? ""}`,
    ),
  ];
  if (issues.length > ROW_CAP) lines.push(`Showing ${ROW_CAP} of ${issues.length} issues.`);
  return lines.join("\n");
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "true");
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function ValidationPanel({ issues }: { issues: StudyIssue[] }) {
  const [copied, setCopied] = useState(false);
  const shown = issues.slice(0, ROW_CAP);
  return (
    <section className="validation-panel" aria-label={copy.validationTitle}>
      <div className="validation-head">
        <h2>{copy.validationTitle}</h2>
        <button
          type="button"
          onClick={() => {
            void copyText(reportText(issues)).then((ok) => setCopied(ok));
          }}
        >
          {copied ? copy.reportCopied : copy.copyReport}
        </button>
      </div>
      <p>
        {issues.length > ROW_CAP
          ? `Showing ${ROW_CAP} of ${issues.length} checks.`
          : `${issues.length} ${issues.length === 1 ? "check" : "checks"}.`}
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
