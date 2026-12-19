import { useEffect, useId, useRef, useState } from "react";
import { copy } from "../copy";
import { citeBibtex, citeCsl, citeMarkdown, downloadName, shareableStudyUrl } from "../lib/cite";
import { rememberedStudySource } from "../lib/osf";
import type { Study } from "../types";

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "true");
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function downloadOsf(study: Study): void {
  const text = rememberedStudySource(study.id) ?? "";
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName(study);
  link.click();
  URL.revokeObjectURL(url);
}

export function ExportCiteMenu({ study, hash }: { study: Study; hash: string }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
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

  const flash = (message: string) => {
    setNotice(message);
    setOpen(false);
  };

  return (
    <div className="export-menu" ref={rootRef}>
      <button
        type="button"
        className="theme-toggle"
        aria-expanded={open}
        aria-controls={menuId}
        aria-haspopup="menu"
        onClick={() => {
          setNotice(null);
          setOpen((current) => !current);
        }}
      >
        {copy.exportCite}
      </button>
      {open ? (
        <div className="export-menu-pop" id={menuId} role="menu" aria-label={copy.exportCite}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              downloadOsf(study);
              flash(copy.downloadedOsf);
            }}
          >
            {copy.downloadOsf}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void copyText(share()).then((ok) => flash(ok ? copy.linkCopied : copy.copyFailed));
            }}
          >
            {copy.copyLink}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void copyText(citeCsl(study, share())).then((ok) => flash(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeCsl}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void copyText(citeBibtex(study, share())).then((ok) => flash(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeBibtex}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void copyText(citeMarkdown(study, share())).then((ok) => flash(ok ? copy.citationCopied : copy.copyFailed));
            }}
          >
            {copy.citeMarkdown}
          </button>
        </div>
      ) : null}
      {notice ? <p className="export-notice">{notice}</p> : null}
    </div>
  );
}
