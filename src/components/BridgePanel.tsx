import { copy } from "../copy";
import { passageById } from "../lib/explore";
import { RELATIONSHIP_LABELS } from "../lib/osf";
import type { Study, WordBridge } from "../types";

const roleLabel = {
  hebrew: copy.hebrew,
  septuagint: copy.septuagint,
  "new-testament": copy.newTestament,
  aramaic: "Aramaic",
} as const;

interface BridgePanelProps {
  study: Study;
  bridges: WordBridge[];
  onPassage: (id: string) => void;
}

export function BridgePanel({ study, bridges, onPassage }: BridgePanelProps) {
  if (!bridges.length) return <p className="empty">{copy.noWords}</p>;

  return (
    <div className="card-stack">
      {bridges.map((bridge) => {
        const relLabel = RELATIONSHIP_LABELS[bridge.relationshipType] ?? "Lexical root";
        return (
          <article key={bridge.id} className="card" data-bridge-id={bridge.id}>
            <div className="card-head">
              <h3>{bridge.title}</h3>
              <span
                className={`relationship-badge rel-${bridge.relationshipType}`}
                title={`Relationship type: ${bridge.relationshipType}`}
              >
                {relLabel}
              </span>
            </div>
            <ol className="steps">
              {bridge.steps.map((step, index) => (
                <li key={`${bridge.id}-${index}`} className={`step step-${step.role}`}>
                  <p className="step-role">{roleLabel[step.role]}</p>
                  {step.script ? (
                    <p
                      className="script"
                      lang={step.role === "hebrew" || step.role === "aramaic" ? "he" : "grc"}
                      dir={step.role === "hebrew" || step.role === "aramaic" ? "rtl" : "ltr"}
                    >
                      {step.script}
                    </p>
                  ) : null}
                  <p className="term">
                    <em>{step.transliteration}</em>
                  </p>
                  <p className="strong">
                    {copy.strongLabel} {step.strong || copy.notRecorded}
                  </p>
                  <p className="gloss">{step.gloss}</p>
                  {step.references.length ? <p className="refs">{step.references.join(" · ")}</p> : null}
                </li>
              ))}
            </ol>
            <p>{bridge.summary}</p>
            <PassageChips study={study} ids={bridge.passageIds} onPassage={onPassage} />
          </article>
        );
      })}
    </div>
  );
}

export function PassageChips({
  study,
  ids,
  onPassage,
}: {
  study: Study;
  ids: string[];
  onPassage: (id: string) => void;
}) {
  const passages = ids.map((id) => passageById(study, id)).filter((passage) => passage != null);
  if (!passages.length) return null;
  return (
    <div className="chip-row">
      <span>{copy.linkedPassages}</span>
      {passages.map((passage) => (
        <button key={passage.id} type="button" onClick={() => onPassage(passage.id)}>
          {passage.reference}
        </button>
      ))}
    </div>
  );
}
