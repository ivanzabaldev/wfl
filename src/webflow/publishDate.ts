const PATTERN = /Last Published:\s*(.+?)\s*$/;
// Webflow's format, e.g. "Sat Nov 28 2026 09:30:00 GMT+0000 (Coordinated Universal Time)".
const WEBFLOW_DATE = /^\w{3} \w{3} \d{1,2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4}/;

/**
 * Reads Webflow's `<!-- Last Published: ... -->` comment from the top of the document.
 * Returns an ISO string for Webflow's date format, the raw text otherwise, or `null` when missing.
 * This is only a hint that the feed may have changed: single CMS items can be published without a
 * full site publish, and this comment is not guaranteed to change then. The cache therefore also
 * limits entries by age (`maxAge` in `data/cache.ts`).
 */
export function readPublishDate(doc: Document = document): string | null {
  const nodes = [
    ...Array.from(doc.childNodes),
    ...Array.from(doc.documentElement?.childNodes ?? []).slice(0, 5),
  ];
  for (const node of nodes) {
    if (node.nodeType !== 8) continue; // Node.COMMENT_NODE
    const match = PATTERN.exec(node.textContent ?? '');
    const raw = match?.[1]?.trim();
    if (!raw) continue;
    const date = WEBFLOW_DATE.exec(raw)?.[0];
    const t = date ? Date.parse(date) : NaN;
    return Number.isNaN(t) ? raw : new Date(t).toISOString();
  }
  return null;
}
