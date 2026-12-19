import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useDeferredValue, type DragEvent, type ReactNode } from "react";
import { BridgePanel } from "./components/BridgePanel";
import { Footer } from "./components/Footer";
import { Header, type StudyChoice } from "./components/Header";
import { ScripturePanel } from "./components/ScripturePanel";
import { ScrollPanel } from "./components/ScrollPanel";
import { ValidationPanel } from "./components/ValidationPanel";
import { VoicePanel } from "./components/VoicePanel";

const MapPanel = lazy(() => import("./components/MapPanel").then((mod) => ({ default: mod.MapPanel })));
import { copy, layerTabs } from "./copy";
import {
  allPassages,
  conflictingStudySelectors,
  isExplorerHash,
  osfGzFromHash,
  stateForIncomingStudy,
  stateFromHash,
  stateToHash,
  studyIdFromHash,
  studyViewHash,
  type ExplorerState,
  type LayerId,
} from "./lib/explore";
import { loadBundledStudy, studyCatalog } from "./lib/load";
import { createStudyLoadController } from "./lib/load-controller";
import { decodeBase64Url, decompressGzipCapped, textFromStudyBytes } from "./lib/osf-semantics";
import { explorerAddress } from "./lib/cite";
import { integrityIssue, isAbortError, loadRemoteStudy, loadStudy, MAX_STUDY_BYTES, StudySizeError, type StudyIssue } from "./lib/osf";
import {
  createTrailingScheduler,
  LOCATION_REPLACE_DELAY_MS,
  replaceLocationHref,
  THEME_STORAGE_KEY,
  writeLocalStorage,
} from "./lib/safe-browser";
import { nextRovingIndex } from "./lib/script";
import { buildStudyIndex, selectStudy } from "./lib/study-index";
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

function rabbinicTitle(study: Study): string {
  return study.rabbinicVerified ? copy.rabbis : copy.rabbisPlain;
}

function loadedNotice(study: Study, where: "external" | "local"): string {
  const place = where === "local" ? "local" : "external";
  const integrity =
    study.integrity === "pin-verified"
      ? "Integrity: pin verified."
      : study.integrity === "self-consistent"
        ? "Integrity: self-consistent."
        : "Integrity: unverified. The content hash does not match the study.";
  return `Loaded ${place} OSF v1 study: ${study.title}. ${integrity}`;
}

export function App() {
  const catalog = useMemo(() => studyCatalog(), []);
  const loads = useRef(createStudyLoadController());
  const [studies, setStudies] = useState<Study[]>([]);
  const [activeStudyId, setActiveStudyId] = useState("");
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [issues, setIssues] = useState<StudyIssue[] | null>(null);
  const [issueTotal, setIssueTotal] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [skipNonce, setSkipNonce] = useState(0);
  const [holdHash, setHoldHash] = useState(
    () => new URLSearchParams(window.location.search).has("study") || Boolean(osfGzFromHash(window.location.hash)),
  );
  const [diagnosticFile, setDiagnosticFile] = useState("study.osf.json");
  const [bootError, setBootError] = useState<string | null>(null);
  const [mapMounted, setMapMounted] = useState(() => window.matchMedia("(min-width: 1100px)").matches);

  const study = useMemo(
    () => studies.find((item) => item.id === activeStudyId) ?? studies[0],
    [studies, activeStudyId],
  );

  const wide = useWideLayout();
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  const [state, setState] = useState<ExplorerState>(emptyState);
  const deferredQuery = useDeferredValue(state.query);
  const selectionState = useMemo(
    () => (deferredQuery === state.query ? state : { ...state, query: deferredQuery }),
    [state, deferredQuery],
  );

  const reportLoadFailure = useCallback((id: number, message: string, nextIssues: StudyIssue[] | null = null, total = nextIssues?.length ?? 0) => {
    if (!loads.current.isCurrent(id)) return;
    setLoadNotice(message);
    setLoadError(true);
    setIssues(nextIssues);
    setIssueTotal(total);
  }, []);

  const commitStudy = useCallback(
    (
      id: number,
      nextStudy: Study,
      notice: string | null,
      requestedHash: string,
      preserveHash: boolean,
      warnings: StudyIssue[] = [],
    ) => {
      if (!loads.current.isCurrent(id)) return;
      setStudies((prev) => {
        const exists = prev.some((item) => item.id === nextStudy.id);
        return exists ? prev.map((item) => (item.id === nextStudy.id ? nextStudy : item)) : [...prev, nextStudy];
      });
      setActiveStudyId(nextStudy.id);
      setState(stateForIncomingStudy(nextStudy, requestedHash, preserveHash));
      const hashIssue = integrityIssue(nextStudy);
      const shown = [...(hashIssue ? [hashIssue] : []), ...warnings];
      setLoadNotice(notice);
      setLoadError(nextStudy.integrity === "unverified");
      setIssues(shown.length ? shown : null);
      setIssueTotal(shown.length);
    },
    [],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const remoteUrl = params.get("study");
    const pin = params.get("sha256");
    const requestedHash = window.location.hash;
    const gz = osfGzFromHash(requestedHash);
    const requestedId = studyIdFromHash(requestedHash);
    const initialId = requestedId && catalog.some((item) => item.id === requestedId) ? requestedId : catalog[0]?.id;
    if (!initialId) {
      setBootError("No study file is loaded from data/studies.");
      return;
    }
    const op = loads.current.start();

    (async () => {
      try {
        const first = await loadBundledStudy(initialId, op.signal);
        if (!loads.current.isCurrent(op.id)) return;
        setStudies([first]);
        setActiveStudyId(first.id);
        if (conflictingStudySelectors(window.location.search, requestedHash)) {
          reportLoadFailure(
            op.id,
            "This link names both an embedded study and a remote study. Open one source at a time.",
          );
          setState(stateForIncomingStudy(first, "", false));
          setHoldHash(false);
          return;
        }
        if (gz) {
          setDiagnosticFile("study.osf.json");
          setLoadNotice("Loading the shared OSF study…");
          try {
            const embeddedText = await decompressGzipCapped(decodeBase64Url(gz));
            const embedded = await loadStudy(embeddedText, "local", { embedded: true, osfGz: gz });
            if (!loads.current.isCurrent(op.id)) return;
            if (!embedded.ok) {
              reportLoadFailure(op.id, embedded.banner, embedded.issues, embedded.totalIssues);
              setHoldHash(false);
              return;
            }
            commitStudy(op.id, embedded.study, loadedNotice(embedded.study, "local"), requestedHash, true, embedded.warnings);
            setHoldHash(false);
          } catch (error) {
            if (!loads.current.isCurrent(op.id) || isAbortError(error)) return;
            const message = error instanceof StudySizeError ? error.message : error instanceof Error ? error.message : String(error);
            reportLoadFailure(op.id, message);
            setHoldHash(false);
          }
          return;
        }
        if (!remoteUrl) {
          setState(stateForIncomingStudy(first, requestedHash, true));
          setHoldHash(false);
          return;
        }
        setState(stateForIncomingStudy(first, "", false));
        setLoadError(false);
        try {
          setDiagnosticFile(new URL(remoteUrl).pathname.split("/").pop() || "study.osf.json");
        } catch {
          setDiagnosticFile("study.osf.json");
        }
        setLoadNotice(`Loading OSF v1 study from ${remoteUrl}…`);
        const result = await loadRemoteStudy(remoteUrl, pin, op.signal);
        if (!loads.current.isCurrent(op.id)) return;
        if (!result.ok) {
          reportLoadFailure(op.id, result.banner, result.issues, result.totalIssues);
          setHoldHash(false);
          return;
        }
        commitStudy(op.id, result.study, loadedNotice(result.study, "external"), requestedHash, true, result.warnings);
        setHoldHash(false);
      } catch (err) {
        if (!loads.current.isCurrent(op.id) || isAbortError(err)) return;
        const message = err instanceof Error ? err.message : String(err);
        setBootError(message);
        reportLoadFailure(op.id, `Could not load external study: ${message}`);
        setHoldHash(false);
      }
    })();

    return () => {
      loads.current.abort();
    };
  }, [catalog, commitStudy, reportLoadFailure]);

  const handleLoadFile = useCallback(
    (file: File) => {
      const op = loads.current.start();
      setDiagnosticFile(file.name);
      if (file.size > MAX_STUDY_BYTES) {
        reportLoadFailure(op.id, "This study exceeds the 5 MB safety limit.", [
          {
            pointer: "/",
            message: "This study exceeds the 5 MB safety limit.",
            line: null,
            column: null,
            expected: String(MAX_STUDY_BYTES),
          },
        ]);
        return;
      }
      file
        .arrayBuffer()
        .then((buffer) => textFromStudyBytes(new Uint8Array(buffer)))
        .then((text) => loadStudy(text, "local"))
        .then((result) => {
          if (!loads.current.isCurrent(op.id)) return;
          if (!result.ok) {
            reportLoadFailure(op.id, `Could not load ${file.name}: ${result.banner}`, result.issues, result.totalIssues);
            return;
          }
          commitStudy(op.id, result.study, loadedNotice(result.study, "local"), "", false, result.warnings);
        })
        .catch((err: unknown) => {
          if (!loads.current.isCurrent(op.id) || isAbortError(err)) return;
          const msg = err instanceof Error ? err.message : String(err);
          reportLoadFailure(op.id, `Could not load ${file.name}: ${msg}`);
        });
    },
    [commitStudy, reportLoadFailure],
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
    writeLocalStorage(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    if (holdHash || !study) return;
    const nextHref = explorerAddress(window.location.href, study, studyViewHash(study, state));
    if (!nextHref) return;
    const passage = study.topics.flatMap((topic) => topic.passages).find((item) => item.id === state.passageId);
    const brandedName = `${copy.appName} – ${copy.appSubtitle}`;
    document.title = passage ? `${passage.reference} · ${brandedName}` : brandedName;
    const scheduler = createTrailingScheduler(LOCATION_REPLACE_DELAY_MS, replaceLocationHref);
    scheduler.schedule(nextHref);
    return () => scheduler.cancel();
  }, [state, study, holdHash]);

  useEffect(() => {
    if (!study) return;
    const onHash = () => {
      if (!isExplorerHash(window.location.hash)) return;
      const requested = studyIdFromHash(window.location.hash);
      const known = requested ? studies.find((item) => item.id === requested) : undefined;
      if (requested && !known && catalog.some((item) => item.id === requested)) {
        const op = loads.current.start();
        loadBundledStudy(requested, op.signal)
          .then((loaded) => {
            if (!loads.current.isCurrent(op.id)) return;
            commitStudy(op.id, loaded, null, window.location.hash, true);
          })
          .catch((err: unknown) => {
            if (!loads.current.isCurrent(op.id) || isAbortError(err)) return;
            const message = err instanceof Error ? err.message : String(err);
            reportLoadFailure(op.id, message);
          });
        return;
      }
      const target = known ?? study;
      if (target.id !== study.id) setActiveStudyId(target.id);
      const next = stateFromHash(target, window.location.hash);
      setState((prev) => (stateToHash(prev, target.id) === stateToHash(next, target.id) ? prev : next));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [catalog, commitStudy, reportLoadFailure, study, studies]);

  useEffect(() => {
    if (!skipNonce) return;
    const target = document.getElementById("reading");
    if (target instanceof HTMLElement) target.focus();
  }, [skipNonce]);

  const focusReading = useCallback(() => {
    setSkipNonce((nonce) => nonce + 1);
  }, []);

  const skipToPassage = useCallback(() => {
    setState((prev) => (prev.layer === "scripture" ? prev : { ...prev, layer: "scripture" }));
    focusReading();
  }, [focusReading]);

  const index = useMemo(() => (study ? buildStudyIndex(study) : null), [study]);
  const selection = useMemo(
    () => (index ? selectStudy(index, selectionState) : null),
    [index, selectionState],
  );

  useEffect(() => {
    if (!selection) return;
    setState((prev) => {
      if (prev.query !== deferredQuery) return prev;
      if (prev.passageId === selection.passageId && prev.topicId === selection.topicId) return prev;
      return { ...prev, passageId: selection.passageId, topicId: selection.topicId };
    });
  }, [deferredQuery, selection]);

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

  const choices = useMemo<StudyChoice[]>(() => {
    const extras = studies.filter((item) => item.origin && item.origin !== "builtin");
    return [
      ...catalog.map((item) => ({ id: item.id, studyNumber: item.studyNumber, title: item.title })),
      ...extras.map((item) => ({
        id: item.id,
        studyNumber: item.studyNumber,
        title: item.title,
        sourceHost: item.sourceHost,
      })),
    ];
  }, [catalog, studies]);

  const selectTopic = useCallback(
    (topicId: string) => {
      if (!study) return;
      const topic = study.topics.find((item) => item.id === topicId);
      setState({
        topicId,
        passageId: topic?.passages[0]?.id ?? null,
        query: "",
        book: null,
        locationId: null,
        layer: "scripture",
      });
    },
    [study],
  );

  const selectPassage = useCallback(
    (id: string) => {
      setState((prev) => {
        const passage = study?.topics.flatMap((topic) => topic.passages).find((item) => item.id === id);
        return { ...prev, passageId: id, topicId: passage?.topicId ?? prev.topicId };
      });
      if (!wide) focusReading();
    },
    [study, wide, focusReading],
  );

  const openPassage = useCallback(
    (id: string) => {
      if (!study) return;
      const passage = allPassages(study).find((item) => item.id === id);
      setState({
        topicId: passage?.topicId ?? null,
        passageId: id,
        query: "",
        book: null,
        locationId: null,
        layer: "scripture",
      });
      if (!wide) focusReading();
    },
    [study, wide, focusReading],
  );

  const selectPlace = useCallback(
    (id: string) => {
      if (!study) return;
      setState((prev) => ({
        ...prev,
        locationId: prev.locationId === id ? null : id,
        query: "",
        layer: "map",
      }));
    },
    [study],
  );

  const onSelectStudy = useCallback(
    (id: string) => {
      const op = loads.current.start();
      const picked = studies.find((item) => item.id === id);
      if (picked) {
        commitStudy(op.id, picked, null, "", false);
        return;
      }
      if (loads.current.isCurrent(op.id)) {
        setLoadError(false);
        setIssues(null);
        setIssueTotal(0);
        setLoadNotice("Loading study…");
      }
      loadBundledStudy(id, op.signal)
        .then((loaded) => commitStudy(op.id, loaded, null, "", false))
        .catch((err: unknown) => {
          if (!loads.current.isCurrent(op.id) || isAbortError(err)) return;
          const message = err instanceof Error ? err.message : String(err);
          reportLoadFailure(op.id, message);
        });
    },
    [studies, commitStudy, reportLoadFailure],
  );

  const showMap = wide || state.layer === "map";
  if (showMap && !mapMounted) setMapMounted(true);

  if (!study || !selection) {
    return (
      <main className="missing">
        <h1>{copy.appName}</h1>
        <p>{copy.appSubtitle}</p>
        <p>{bootError ?? copy.loadingStudy}</p>
      </main>
    );
  }

  const passages = selection.passages;
  const bridges = selection.bridges;
  const chapterBridges = selection.contextualBridges;
  const voices = selection.voices;
  const parallels = selection.parallels;
  const emphasis = selection.emphasis;
  const topic = study.topics.find((item) => item.id === state.topicId);
  const place = study.locations.find((item) => item.id === state.locationId);
  const passageWord = passages.length === 1 ? "passage" : "passages";
  const shownQuery = selectionState.query;
  const status = place
    ? `Place – ${place.ancientName} · ${passages.length} ${passageWord}`
    : state.book
      ? `Book – ${state.book} · ${passages.length} ${passageWord}`
      : shownQuery.trim()
        ? `Search – ${passages.length} ${passageWord}`
        : `Chapter – ${topic?.title ?? study.title}`;
  const searchStatus = shownQuery.trim() ? `${passages.length} ${passageWord}` : "";

  const setLayer = (layer: LayerId) => setState((prev) => ({ ...prev, layer }));
  const rabbisLabel = rabbinicTitle(study);
  const counts: Record<LayerId, number> = {
    scripture: passages.length,
    words: bridges.length,
    rabbis: voices.length,
    scrolls: parallels.length,
    map: study.locations.length,
  };

  return (
    <div
      className={`app-shell${dragging ? " is-dragging" : ""}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Header
        study={study}
        choices={choices}
        shareHash={studyViewHash(study, state)}
        query={state.query}
        book={state.book}
        books={books}
        theme={theme}
        searchStatus={searchStatus}
        onSelectStudy={onSelectStudy}
        onLoadFile={handleLoadFile}
        onQuery={(query) => setState((prev) => ({ ...prev, query, book: null, locationId: null }))}
        onBook={(book) =>
          setState((prev) => ({ ...prev, book: book || null, query: "", locationId: null, layer: "scripture" }))
        }
        onTheme={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
        onSkip={skipToPassage}
      />
      {loadNotice ? (
        <div className={`load-banner${loadError ? " is-error" : ""}`} role={loadError ? "alert" : "status"}>
          <span>{loadNotice}</span>
          <button
            type="button"
            onClick={() => {
              setLoadNotice(null);
              setLoadError(false);
              setIssues(null);
              setIssueTotal(0);
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {issues?.length ? (
        <ValidationPanel issues={issues} totalIssues={issueTotal} fileName={diagnosticFile} />
      ) : null}
      <main className="workspace" lang={study.language || "en"}>
        <nav className="chapters" aria-label={copy.chapters}>
          <p className="kicker">{copy.chapters}</p>
          <ol>
            {study.topics.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-topic-id={item.id}
                  aria-current={item.id === state.topicId && !state.query && !state.book && !state.locationId ? "true" : undefined}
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
          <div className="topic-chips" role="navigation" aria-label={copy.chapters}>
            {study.topics.map((item) => (
              <button
                key={item.id}
                type="button"
                data-topic-id={item.id}
                aria-current={item.id === state.topicId && !state.query && !state.book && !state.locationId ? "true" : undefined}
                onClick={() => selectTopic(item.id)}
              >
                {item.number} {item.title}
              </button>
            ))}
          </div>
          <div className="status-bar">
            <p>{status}</p>
            {state.query || state.book || state.locationId ? (
              <button type="button" onClick={() => topic && selectTopic(topic.id)}>
                {state.locationId ? copy.clearPlace : state.book ? copy.clearBook : copy.clearSearch}
              </button>
            ) : null}
          </div>
          <LayerTabs layer={state.layer} counts={counts} onLayer={setLayer} />
          <div className="stage">
            <Panel id="scripture" title={copy.scripture} wide={wide} active={wide || state.layer === "scripture"} count={passages.length}>
              <ScripturePanel
                passages={passages}
                selectedId={state.passageId}
                onSelect={selectPassage}
                onTheme={(themeName) =>
                  setState((prev) => ({ ...prev, query: themeName, book: null, locationId: null, layer: "scripture" }))
                }
              />
            </Panel>
            <Panel id="words" title={copy.words} wide={wide} active={wide || state.layer === "words"} count={bridges.length}>
              <BridgePanel study={study} bridges={bridges} contextual={chapterBridges} onPassage={openPassage} />
            </Panel>
            <Panel id="rabbis" title={rabbisLabel} wide={wide} active={wide || state.layer === "rabbis"} count={voices.length}>
              <VoicePanel study={study} voices={voices} onPassage={openPassage} />
            </Panel>
            <Panel id="scrolls" title={copy.scrolls} wide={wide} active={wide || state.layer === "scrolls"} count={parallels.length}>
              <ScrollPanel study={study} parallels={parallels} onPassage={openPassage} />
            </Panel>
            <Panel id="map" title={copy.map} wide={wide} active={wide || state.layer === "map"} count={study.locations.length}>
              {mapMounted ? (
                <Suspense fallback={<p className="empty">Loading the map…</p>}>
                  <MapPanel
                    study={study}
                    emphasis={emphasis}
                    activeId={state.locationId}
                    visible={showMap}
                    theme={theme}
                    onPlace={selectPlace}
                    onPassage={openPassage}
                  />
                </Suspense>
              ) : (
                <p className="empty">Open the map to load places.</p>
              )}
            </Panel>
          </div>
        </div>
      </main>
      <Footer study={study} />
    </div>
  );
}

function LayerTabs({
  layer,
  counts,
  onLayer,
}: {
  layer: LayerId;
  counts: Record<LayerId, number>;
  onLayer: (layer: LayerId) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  return (
    <div className="layer-tabs" role="tablist" aria-label="Layers" aria-orientation="horizontal">
      {layerTabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(node) => {
            refs.current[index] = node;
          }}
          id={`layer-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={layer === tab.id}
          aria-controls={`panel-${tab.id}`}
          tabIndex={layer === tab.id ? 0 : -1}
          onClick={() => onLayer(tab.id)}
          onKeyDown={(event) => {
            const next = nextRovingIndex(index, event.key, layerTabs.length);
            if (next == null) return;
            event.preventDefault();
            onLayer(layerTabs[next].id);
            refs.current[next]?.focus();
          }}
        >
          {tab.label}
          <span>{counts[tab.id]}</span>
        </button>
      ))}
    </div>
  );
}

function Panel({
  id,
  title,
  count,
  active,
  wide,
  children,
}: {
  id: LayerId;
  title: string;
  count: number;
  active: boolean;
  wide: boolean;
  children: ReactNode;
}) {
  const titleId = `panel-${id}-title`;
  return (
    <section
      id={`panel-${id}`}
      className={`panel panel-${id}${active ? " active" : ""}`}
      role={wide ? "region" : "tabpanel"}
      aria-labelledby={wide ? titleId : `layer-tab-${id}`}
      hidden={!active}
    >
      <header className="panel-head">
        <h2 id={titleId}>{title}</h2>
        <span>{count}</span>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function emptyState(): ExplorerState {
  return { topicId: null, passageId: null, query: "", book: null, locationId: null, layer: "scripture" };
}
