import { copy } from "../copy";
import type { Passage } from "../types";

interface ScripturePanelProps {
  passages: Passage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onTheme: (theme: string) => void;
}

function verses(text: string): { n: string; body: string }[] {
  return text.split("\n").map((line) => {
    const match = /^(\d+)\s+([\s\S]*)$/.exec(line);
    if (!match) return { n: "", body: line };
    return { n: match[1], body: match[2] };
  });
}

export function ScripturePanel({ passages, selectedId, onSelect, onTheme }: ScripturePanelProps) {
  const index = passages.findIndex((passage) => passage.id === selectedId);
  const passage = index >= 0 ? passages[index] : undefined;
  const previous = index > 0 ? passages[index - 1] : undefined;
  const next = index >= 0 ? passages[index + 1] : undefined;

  return (
    <>
      {passage ? (
        <article className="reading" id="reading" tabIndex={-1} data-passage-id={passage.id}>
          <div className="reading-nav">
            <button type="button" onClick={() => previous && onSelect(previous.id)} disabled={!previous}>
              {copy.previous}
            </button>
            <button type="button" onClick={() => next && onSelect(next.id)} disabled={!next}>
              {copy.next}
            </button>
          </div>
          <p className="kicker">
            {passage.book} · {passage.translation}
          </p>
          <h3>
            <bdi>{passage.reference}</bdi>
          </h3>
          {passage.lead ? <p className="lead">{passage.lead}</p> : null}
          <div className="verses">
            {verses(passage.text).map((verse, verseIndex) => (
              <p className="verse" key={`${passage.id}-${verseIndex}`}>
                {verse.n ? <span className="verse-no">{verse.n}</span> : <span />}
                <span>{verse.body}</span>
              </p>
            ))}
          </div>
          {passage.themes.length ? (
            <ul className="theme-row">
              {passage.themes.map((theme) => (
                <li key={theme}>
                  <button type="button" onClick={() => onTheme(theme)}>
                    {theme}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </article>
      ) : (
        <p className="empty" id="reading" tabIndex={-1}>
          {copy.noPassage}
        </p>
      )}
      <h3 className="chain-label">{copy.chainLabel}</h3>
      <ol className="chain">
        {passages.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={item.id === selectedId ? "is-current" : undefined}
              data-passage-id={item.id}
              aria-current={item.id === selectedId ? "true" : undefined}
              onClick={() => onSelect(item.id)}
            >
              <span className="chain-ref">
                <bdi>{item.reference}</bdi>
              </span>
              <span className="chain-title">{item.title}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
