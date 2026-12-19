import { copy } from "../copy";
import { passageById } from "../lib/explore";
import { RELATIONSHIP_LABELS } from "../lib/osf";
import { scriptAttributes } from "../lib/script";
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
  contextual?: WordBridge[];
  onPassage: (id: string) => void;
}

function BridgeCard({
  study,
  bridge,
  onPassage,
}: {
  study: Study;
  bridge: WordBridge;
  onPassage: (id: string) => void;
}) {
  const relLabel = RELATIONSHIP_LABELS[bridge.relationshipType] ?? bridge.relationshipType;
  return (
    <article className="card" data-bridge-id={bridge.id}>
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
        {bridge.steps.map((step, index) => {
          const direction = scriptAttributes(step.role);
          return (
            <li key={`${bridge.id}-${index}`} className={`step step-${step.role}`}>
              <p className="step-role">{roleLabel[step.role]}</p>
              {step.script ? (
                <bdi className="script" lang={direction.lang} dir={direction.dir}>
                  {step.script}
                </bdi>
              ) : null}
              <p className="term">
                <em>{step.transliteration}</em>
              </p>
              <p className="strong">
                {copy.strongLabel} {step.strong || copy.notRecorded}
              </p>
              <p className="gloss">{step.gloss}</p>
              {step.references.length ? (
                <p className="refs">
                  {step.references.map((reference, refIndex) => (
                    <span key={`${reference}-${refIndex}`}>
                      {refIndex > 0 ? " · " : null}
                      <bdi>{reference}</bdi>
                    </span>
                  ))}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      <p>{bridge.summary}</p>
      <PassageChips study={study} ids={bridge.passageIds} onPassage={onPassage} />
    </article>
  );
}

export function BridgePanel({ study, bridges, contextual = [], onPassage }: BridgePanelProps) {
  if (!bridges.length && !contextual.length) return <p className="empty">{copy.noWords}</p>;

  return (
    <div className="card-stack">
      {bridges.map((bridge) => (
        <BridgeCard key={bridge.id} study={study} bridge={bridge} onPassage={onPassage} />
      ))}
      {contextual.length ? (
        <section className="contextual-bridges" aria-label={copy.elsewhereInChapter}>
          <h3 className="chain-label">{copy.elsewhereInChapter}</h3>
          {contextual.map((bridge) => (
            <BridgeCard key={bridge.id} study={study} bridge={bridge} onPassage={onPassage} />
          ))}
        </section>
      ) : null}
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
          <bdi>{passage.reference}</bdi>
        </button>
      ))}
    </div>
  );
}
