/** An https URL, or null when the href is empty, relative, or another scheme. */
export function httpsOutboundUrl(href: string): URL | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function OutboundLink({ href, label }: { href: string; label: string }) {
  const url = httpsOutboundUrl(href);
  if (!url) {
    if (!href.trim()) return null;
    return <span>{label}</span>;
  }
  return (
    <a href={url.toString()} target="_blank" rel="noreferrer">
      {`${label} (${url.hostname})`}
    </a>
  );
}
