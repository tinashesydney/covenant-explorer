/**
 * Split a copyright notice into text and https links.
 * `www.Lockman.org` becomes a link to the publisher. Other schemes stay text.
 */
export function noticeSegments(notice: string): Array<{ text: string; href: string | null }> {
  const pattern = /www\.lockman\.org|https:\/\/[^\s<>"']+/gi;
  const parts: Array<{ text: string; href: string | null }> = [];
  let last = 0;
  for (const match of notice.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: notice.slice(last, start), href: null });
    const text = match[0];
    const href =
      text.toLowerCase() === "www.lockman.org" ? "https://www.lockman.org/" : httpsOutboundUrl(text)?.toString() ?? null;
    parts.push({ text, href });
    last = start + text.length;
  }
  if (last < notice.length) parts.push({ text: notice.slice(last), href: null });
  if (parts.length === 0 && notice) parts.push({ text: notice, href: null });
  return parts;
}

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
    <a href={url.toString()} target="_blank" rel="noopener noreferrer">
      {`${label} (${url.hostname})`}
    </a>
  );
}
