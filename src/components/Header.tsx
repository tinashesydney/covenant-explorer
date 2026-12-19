import { useRef } from "react";
import { copy } from "../copy";
import type { Study } from "../types";
import { ExportCiteMenu } from "./ExportCiteMenu";
import { StudyStatus } from "./StudyStatus";

export interface StudyChoice {
  id: string;
  studyNumber: number;
  title: string;
  sourceHost?: string;
}

interface HeaderProps {
  study: Study;
  choices: StudyChoice[];
  shareHash: string;
  query: string;
  book: string | null;
  books: string[];
  theme: "light" | "dark";
  onSelectStudy: (id: string) => void;
  onLoadFile: (file: File) => void;
  onQuery: (value: string) => void;
  onBook: (book: string) => void;
  onTheme: () => void;
  onSkip: () => void;
  searchStatus: string;
}

export function Header({
  study,
  choices,
  shareHash,
  query,
  book,
  books,
  theme,
  onSelectStudy,
  onLoadFile,
  onQuery,
  onBook,
  onTheme,
  onSkip,
  searchStatus,
}: HeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className="site-header">
      <a
        className="skip"
        href="#reading"
        onClick={(event) => {
          event.preventDefault();
          onSkip();
        }}
      >
        Skip to the passage
      </a>
      <div className="header-inner">
        <div className="brand">
          <p className="eyebrow">
            {study.series} · Study {study.studyNumber} · {study.edition}
            {study.osfVersion ? ` · OSF v${study.osfVersion}` : ""}
          </p>
          <h1>{copy.appName}</h1>
          <p className="brand-subtitle">{copy.appSubtitle}</p>
          <p className="subtitle">{study.subtitle}</p>
          <StudyStatus study={study} />
        </div>
        <div className="header-tools">
          <label className="study-pick">
            <span>Study</span>
            <select
              aria-label="Choose a study"
              value={study.id}
              onChange={(event) => onSelectStudy(event.target.value)}
            >
              {choices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sourceHost ? `${item.title} (${item.sourceHost})` : `${item.studyNumber}. ${item.title}`}
                </option>
              ))}
            </select>
          </label>
          <form className="search" role="search" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor="study-search">{copy.searchLabel}</label>
            <input
              id="study-search"
              type="search"
              value={query}
              placeholder={copy.searchPlaceholder}
              onChange={(event) => onQuery(event.target.value)}
              autoComplete="off"
              aria-describedby="search-count"
            />
            <p id="search-count" className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
              {searchStatus}
            </p>
          </form>
          <label className="book-pick">
            <span>{copy.bookLabel}</span>
            <select
              aria-label="Search by book"
              value={book ?? ""}
              onChange={(event) => onBook(event.target.value)}
            >
              <option value="">{copy.bookLabel}</option>
              {books.map((book) => (
                <option key={book} value={book}>
                  {book}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.osf.json,.gz,application/json,application/gzip"
            className="file-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onLoadFile(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="theme-toggle"
            onClick={() => fileInputRef.current?.click()}
            title="Load a local OSF v1 JSON study (or drag and drop onto the page)"
          >
            Load OSF JSON
          </button>
          <ExportCiteMenu study={study} hash={shareHash} />
          <button type="button" className="theme-toggle" aria-pressed={theme === "dark"} onClick={onTheme}>
            {theme === "dark" ? copy.useLight : copy.useDark}
          </button>
        </div>
      </div>
    </header>
  );
}
