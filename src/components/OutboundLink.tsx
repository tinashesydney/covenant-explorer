export function OutboundLink({ href, label }: { href: string; label: string }) {
  const trimmed = href.trim();
  if (!trimmed) return null;
  let host = "";
  try {
    host = new URL(trimmed).hostname;
  } catch {
    host = "";
  }
  return (
    <a href={trimmed} target="_blank" rel="noreferrer">
      {host ? `${label} (${host})` : label}
    </a>
  );
}
