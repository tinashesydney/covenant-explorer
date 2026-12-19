import { copy } from "../copy";
import type { RabbinicVoice, Study } from "../types";
import { PassageChips } from "./BridgePanel";

interface VoicePanelProps {
  study: Study;
  voices: RabbinicVoice[];
  onPassage: (id: string) => void;
}

export function VoicePanel({ study, voices, onPassage }: VoicePanelProps) {
  if (!voices.length) return <p className="empty">{copy.noRabbis}</p>;

  return (
    <div className="card-stack">
      {voices.map((voice) => {
        const href = voice.links[0]?.url || voice.sefariaUrl;
        return (
          <article key={voice.id} className="card" data-voice-id={voice.id}>
            <p className="kicker">{voice.work}</p>
            <h3>{voice.heading}</h3>
            <p className="citation">{voice.citation}</p>
            <p className="prose">{voice.summary}</p>
            <p className="edition">{voice.edition}</p>
            {href ? (
              <a href={href} target="_blank" rel="noreferrer">
                {copy.openSefaria}
              </a>
            ) : null}
            <PassageChips study={study} ids={voice.passageIds} onPassage={onPassage} />
          </article>
        );
      })}
    </div>
  );
}
