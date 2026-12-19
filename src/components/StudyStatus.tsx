import { dimensionStatuses, evidenceHeadline, evidenceTone, formatDimensionStatus, integrityLabel } from "../lib/evidence";
import type { Study } from "../types";

export function StudyStatus({ study, detailed = false }: { study: Study; detailed?: boolean }) {
  const tone = evidenceTone(study);
  const integrity = study.integrity ?? "unverified";
  const dimensions = dimensionStatuses(study);
  return (
    <div className="integrity-block">
      <div className="study-badges" role="group" aria-label="Integrity and evidence">
        <span className={`status-badge integrity-${integrity}`} data-integrity={integrity}>
          {integrityLabel(study)}
        </span>
        <span className={`status-badge evidence-${tone}`} data-evidence={tone}>
          {evidenceHeadline(study)}
        </span>
        {study.sourceHost ? (
          <span className="status-badge source-host" data-source-host={study.sourceHost}>
            {study.sourceHost}
          </span>
        ) : null}
      </div>
      {detailed ? (
        <ul className="evidence-dimensions">
          {dimensions.map((item) => (
            <li key={item.key} data-dimension={item.key} data-status={item.status}>
              {item.label}: {formatDimensionStatus(item.status)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
