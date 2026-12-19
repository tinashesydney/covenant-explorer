import { copy } from "../copy";
import type { Study } from "../types";
import { StudyStatus } from "./StudyStatus";

export function Footer({ study }: { study: Study }) {
  const checker = study.evidence?.verifier
    ? `Recorded by ${study.evidence.verifier}${study.evidence.verifierVersion ? ` ${study.evidence.verifierVersion}` : ""}`
    : null;
  return (
    <footer className="site-footer">
      <p className="copyright-notice">{study.copyrightNotice}</p>
      <StudyStatus study={study} detailed />
      <p className="licence">
        MIT Licence · {copy.appName} · {copy.appSubtitle}
        {study.osfVersion ? ` · OSF v${study.osfVersion}` : ""}
      </p>
      <p className="netlify-credit">
        This site is powered by{" "}
        <a href="https://www.netlify.com" target="_blank" rel="noopener noreferrer">
          Netlify
        </a>
        .
      </p>
      <details>
        <summary>{copy.sources}</summary>
        <p>{copy.about}</p>
        <p className="provenance">{study.provenance}</p>
        {checker ? <p className="provenance">{checker}</p> : null}
        {study.contentHash ? <p className="provenance">Content hash: {study.contentHash}</p> : null}
        <ul>
          {study.bibliography.map((entry) => (
            <li key={entry}>{entry}</li>
          ))}
        </ul>
      </details>
    </footer>
  );
}
