import { useEffect, useId, useRef, useState } from "react";
import { copy } from "../copy";
import { citeBibtex, citeCsl, citeMarkdown, downloadName, shareBlockReason, shareableStudyUrl } from "../lib/cite";
import { copyText } from "../lib/clipboard";
import { rememberedStudySource } from "../lib/osf";
import type { Study } from "../types";

export const REVOKE_OBJECT_URL_DELAY_MS = 1000;

function downloadOsf(study: Study): void {
  const text = rememberedStudySource(study.id) ?? "";
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName(study);
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_OBJECT_URL_DELAY_MS);
}

export function ExportCiteMenu({ study, hash }: { study: Study; hash: string }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const menuId = useId();
  const localNoteId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const shareNote = shareBlockReason(study);
  const sharingDisabled = shareNote !== null;

  const close = (message?: string) => {
    if (message) setNotice(message);
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const share = () => shareableStudyUrl(window.location.href, study, hash);

  return (
    <div className="export-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="theme-toggle"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          setNotice("");
          setOpen((current) => !current);
        }}
      >
        {copy.exportCite}
      </button>
      {open ? (
        <div className="export-menu-pop" id={menuId}>
          <button
            type="button"
            onClick={() => {
              downloadOsf(study);
              close(copy.downloadedOsf);
            }}
          >
            {copy.downloadOsf}
          </button>
          {shareNote ? (
            <p id={localNoteId} className="export-local-note">
              {shareNote}
            </p>
          ) : null}
          <button
            type="button"
            disabled={sharingDisabled}
            aria-describedby={sharingDisabled ? localNoteId : undefined}
            onClick={() => {
              const url = share();
              if (!url) {
                close(shareNote ?? copy.localShareNote);
                return;
              }
              void copyText(url).then((ok) => close(ok ? copy.linkCopied : copy.copyFailed));
            }}
          >
            {copy.copyLink}
          </button>
          <button
            type="button"
            onClick={() => {
              void copyText(citeCsl(study, share())).then((ok) => close(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeCsl}
          </button>
          <button
            type="button"
            onClick={() => {
              void copyText(citeBibtex(study, share())).then((ok) => close(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeBibtex}
          </button>
          <button
            type="button"
            onClick={() => {
              void copyText(citeMarkdown(study, share())).then((ok) => close(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeMarkdown}
          </button>
        </div>
      ) : null}
      <p className={`export-notice${notice ? "" : " is-empty"}`} role="status" aria-live="polite" aria-atomic="true">
        {notice}
      </p>
    </div>
  );
}
