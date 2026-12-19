import { copy } from "../copy";
import type { RabbinicVoice, Study } from "../types";
import { PassageChips } from "./BridgePanel";
import { OutboundLink } from "./OutboundLink";

export function rabbinicLinkLabel(href: string): string {
  try {
    const host = new URL(href.trim()).hostname.toLowerCase().replace(/\.$/, "");
    if (host === "sefaria.org" || host === "www.sefaria.org") return copy.openSefaria;
  } catch {
    // A missing or relative address is not a Sefaria page.
  }
  return copy.openClaimedSource;
}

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
        const href = voice.links.find((link) => link.url.trim())?.url || voice.sefariaUrl;
        return (
          <article key={voice.id} className="card" data-voice-id={voice.id}>
            <p className="kicker">{voice.work}</p>
            <h3>{voice.heading}</h3>
            <p className="citation">{voice.citation}</p>
            <p className="prose">{voice.summary}</p>
            <p className="edition">{voice.edition}</p>
            <OutboundLink href={href} label={rabbinicLinkLabel(href)} />
            <PassageChips study={study} ids={voice.passageIds} onPassage={onPassage} />
          </article>
        );
      })}
    </div>
  );
}
