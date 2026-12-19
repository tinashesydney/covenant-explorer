import { copy } from "../copy";
import type { AncientParallel, Study } from "../types";
import { PassageChips } from "./BridgePanel";
import { OutboundLink } from "./OutboundLink";

interface ScrollPanelProps {
  study: Study;
  parallels: AncientParallel[];
  onPassage: (id: string) => void;
}

export function ScrollPanel({ study, parallels, onPassage }: ScrollPanelProps) {
  if (!parallels.length) return <p className="empty">{copy.noScrolls}</p>;

  return (
    <div className="card-stack">
      {parallels.map((parallel) => (
        <article key={parallel.id} className="card" data-parallel-id={parallel.id}>
          <p className="kicker">
            {parallel.tradition} · {parallel.dateLabel}
          </p>
          <h3>{parallel.title}</h3>
          <p className="citation">{parallel.citation}</p>
          <p className="prose">{parallel.summary}</p>
          {parallel.explanation ? <p>{parallel.explanation}</p> : null}
          <OutboundLink href={parallel.sourceUrl} label={copy.openSource} />
          <PassageChips study={study} ids={parallel.passageIds} onPassage={onPassage} />
        </article>
      ))}
    </div>
  );
}
