import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { BridgePanel } from "./components/BridgePanel";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { ScripturePanel } from "./components/ScripturePanel";
import { ScrollPanel } from "./components/ScrollPanel";
import { VoicePanel } from "./components/VoicePanel";

const MapPanel = lazy(() => import("./components/MapPanel").then((mod) => ({ default: mod.MapPanel })));
import { copy, layerTabs } from "./copy";
import {
  allPassages,
  emphasisedLocationIds,
  ensurePassage,
  passagePool,
  stateFromHash,
  stateToHash,
  visibleBridges,
  visibleParallels,
  visibleVoices,
  type ExplorerState,
  type LayerId,
} from "./lib/explore";
import { loadStudies } from "./lib/load";
import { fetchStudyFromUrl, parseStudyPayload } from "./lib/osf";
import type { Study } from "./types";

function useWideLayout(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1100px)");
    const onChange = () => setWide(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return wide;
}

export function App() {
  const builtInStudies = useMemo(() => loadStudies(), []);
  const [studies, setStudies] = useState<Study[]>(builtInStudies);
  const [activeStudyId, setActiveStudyId] = useState<string>(() => builtInStudies[0]?.id ?? "");
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const study = useMemo(
    () => studies.find((item) => item.id === activeStudyId) ?? studies[0],
    [studies, activeStudyId],
  );

  const wide = useWideLayout();
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  const [state, setState] = useState<ExplorerState>(() =>
    study ? stateFromHash(study, window.location.hash) : emptyState(),
  );

  const activateStudy = useCallback((nextStudy: Study, notice?: string) => {
    setStudies((prev) => {
      const exists = prev.some((item) => item.id === nextStudy.id);
      return exists ? prev.map((item) => (item.id === nextStudy.id ? nextStudy : item)) : [...prev, nextStudy];
    });
    setActiveStudyId(nextStudy.id);
    setState(stateFromHash(nextStudy, ""));
    setLoadNotice(notice ?? null);
  }, []);

  // Support ?study=<https-url> query parameter on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const remoteUrl = params.get("study");
    if (!remoteUrl) return;
    let cancelled = false;
    setLoadNotice(`Loading OSF v1 study from ${remoteUrl}…`);
    fetchStudyFromUrl(remoteUrl)
      .then((loaded) => {
        if (!cancelled) activateStudy(loaded, `Loaded external OSF v1 study: ${loaded.title}`);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setLoadNotice(`Could not load external study: ${msg}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activateStudy]);

  const handleLoadFile = useCallback(
    (file: File) => {
      file
        .text()
        .then((text) => {
          const parsed = parseStudyPayload(JSON.parse(text));
          activateStudy(parsed, `Loaded local OSF v1 study: ${parsed.title}`);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          setLoadNotice(`Could not load ${file.name}: ${msg}`);
        });
    },
    [activateStudy],
  );

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!dragging) setDragging(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget === event.target) setDragging(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handleLoadFile(file);
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("covenant-explorer-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!study) return;
    const next = stateToHash(state);
    const current = window.location.hash || "#";
    if (current !== next) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${next}`);
    }
    const passage = study.topics.flatMap((topic) => topic.passages).find((item) => item.id === state.passageId);
    const brandedName = `${copy.appName} – ${copy.appSubtitle}`;
    document.title = passage ? `${passage.reference} · ${brandedName}` : brandedName;
  }, [state, study]);

  useEffect(() => {
    if (!study) return;
    const onHash = () => {
      const next = stateFromHash(study, window.location.hash);
      setState((prev) => (stateToHash(prev) === stateToHash(next) ? prev : next));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [study]);

  const books = useMemo(() => {
    if (!study) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const passage of allPassages(study)) {
      if (!seen.has(passage.book)) {
        seen.add(passage.book);
        list.push(passage.book);
      }
    }
    return list;
  }, [study]);

  const selectTopic = useCallback(
    (topicId: string) => {
      if (!study) return;
      const topic = study.topics.find((item) => item.id === topicId);
      setState(
        ensurePassage(study, {
          topicId,
          passageId: topic?.passages[0]?.id ?? null,
          query: "",
          locationId: null,
          layer: "scripture",
        }),
      );
    },
    [study],
  );

  const selectPassage = useCallback(
    (id: string) => {
      setState((prev) => {
        const passage = study?.topics.flatMap((topic) => topic.passages).find((item) => item.id === id);
        return { ...prev, passageId: id, topicId: passage?.topicId ?? prev.topicId };
      });
    },
    [study],
  );

  const openPassage = useCallback(
    (id: string) => {
      if (!study) return;
      const passage = allPassages(study).find((item) => item.id === id);
      setState({
        topicId: passage?.topicId ?? null,
        passageId: id,
        query: "",
        locationId: null,
        layer: "scripture",
      });
    },
    [study],
  );

  const selectPlace = useCallback(
    (id: string) => {
      if (!study) return;
      setState((prev) =>
        ensurePassage(study, {
          ...prev,
          locationId: prev.locationId === id ? null : id,
          query: "",
          layer: "map",
        }),
      );
    },
    [study],
  );

  if (!study) {
    return (
      <main className="missing">
        <h1>{copy.appName}</h1>
        <p>{copy.appSubtitle}</p>
        <p>No study file is loaded from data/studies.</p>
      </main>
    );
  }

  const passages = passagePool(study, state);
  const bridges = visibleBridges(study, state);
  const voices = visibleVoices(study, state);
  const parallels = visibleParallels(study, state);
  const emphasis = emphasisedLocationIds(study, state);
  const topic = study.topics.find((item) => item.id === state.topicId);
  const place = study.locations.find((item) => item.id === state.locationId);
  const status = place
    ? `Place – ${place.ancientName} · ${passages.length} ${passages.length === 1 ? "passage" : "passages"}`
    : state.query.trim()
      ? `Search – ${passages.length} ${passages.length === 1 ? "passage" : "passages"}`
      : `Chapter – ${topic?.title ?? study.title}`;

  const setLayer = (layer: LayerId) => setState((prev) => ({ ...prev, layer }));

  return (
    <div
      className={`app-shell${dragging ? " is-dragging" : ""}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Header
        study={study}
        studies={studies}
        query={state.query}
        books={books}
        theme={theme}
        onSelectStudy={(id) => {
          const picked = studies.find((item) => item.id === id);
          if (picked) {
            setActiveStudyId(picked.id);
            setState(stateFromHash(picked, ""));
            setLoadNotice(null);
          }
        }}
        onLoadFile={handleLoadFile}
        onQuery={(query) => setState((prev) => ensurePassage(study, { ...prev, query, locationId: null }))}
        onBook={(book) => setState((prev) => ensurePassage(study, { ...prev, query: book, locationId: null, layer: "scripture" }))}
        onTheme={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
      />
      {loadNotice ? (
        <div className="load-banner" role="status">
          <span>{loadNotice}</span>
          <button type="button" onClick={() => setLoadNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
      <div className="workspace">
        <nav className="chapters" aria-label={copy.chapters}>
          <p className="kicker">{copy.chapters}</p>
          <ol>
            {study.topics.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-topic-id={item.id}
                  aria-current={item.id === state.topicId && !state.query && !state.locationId ? "true" : undefined}
                  onClick={() => selectTopic(item.id)}
                >
                  <span>{item.number}</span>
                  {item.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="stage-wrap">
          <p className="synced">{copy.synced}</p>
          <div className="topic-chips" aria-label={copy.chapters}>
            {study.topics.map((item) => (
              <button
                key={item.id}
                type="button"
                data-topic-id={item.id}
                aria-current={item.id === state.topicId && !state.query && !state.locationId ? "true" : undefined}
                onClick={() => selectTopic(item.id)}
              >
                {item.number} {item.title}
              </button>
            ))}
          </div>
          <div className="status-bar">
            <p>{status}</p>
            {state.query || state.locationId ? (
              <button type="button" onClick={() => topic && selectTopic(topic.id)}>
                {state.locationId ? copy.clearPlace : copy.clearSearch}
              </button>
            ) : null}
          </div>
          <div className="layer-tabs" role="tablist" aria-label="Layers">
            {layerTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={state.layer === tab.id}
                onClick={() => setLayer(tab.id)}
              >
                {tab.label}
                <span>
                  {tab.id === "scripture"
                    ? passages.length
                    : tab.id === "words"
                      ? bridges.length
                      : tab.id === "rabbis"
                        ? voices.length
                        : tab.id === "scrolls"
                          ? parallels.length
                          : study.locations.length}
                </span>
              </button>
            ))}
          </div>
          <div className="stage">
            <Panel id="scripture" title={copy.scripture} active={wide || state.layer === "scripture"} count={passages.length}>
              <ScripturePanel
                passages={passages}
                selectedId={state.passageId}
                onSelect={selectPassage}
                onTheme={(themeName) =>
                  setState((prev) => ensurePassage(study, { ...prev, query: themeName, locationId: null, layer: "scripture" }))
                }
              />
            </Panel>
            <Panel id="words" title={copy.words} active={wide || state.layer === "words"} count={bridges.length}>
              <BridgePanel study={study} bridges={bridges} onPassage={openPassage} />
            </Panel>
            <Panel id="rabbis" title={copy.rabbis} active={wide || state.layer === "rabbis"} count={voices.length}>
              <VoicePanel study={study} voices={voices} onPassage={openPassage} />
            </Panel>
            <Panel id="scrolls" title={copy.scrolls} active={wide || state.layer === "scrolls"} count={parallels.length}>
              <ScrollPanel study={study} parallels={parallels} onPassage={openPassage} />
            </Panel>
            <Panel id="map" title={copy.map} active={wide || state.layer === "map"} count={study.locations.length}>
              <Suspense fallback={<p className="empty">Loading the map…</p>}>
                <MapPanel
                  study={study}
                  emphasis={emphasis}
                  activeId={state.locationId}
                  visible={wide || state.layer === "map"}
                  theme={theme}
                  onPlace={selectPlace}
                  onPassage={openPassage}
                />
              </Suspense>
            </Panel>
          </div>
        </div>
      </div>
      <Footer study={study} />
    </div>
  );
}

function Panel({
  id,
  title,
  count,
  active,
  children,
}: {
  id: LayerId;
  title: string;
  count: number;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id === "scripture" ? "reading" : undefined}
      className={`panel panel-${id}${active ? " active" : ""}`}
      aria-label={title}
    >
      <header className="panel-head">
        <h2>{title}</h2>
        <span>{count}</span>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function emptyState(): ExplorerState {
  return { topicId: null, passageId: null, query: "", locationId: null, layer: "scripture" };
}
