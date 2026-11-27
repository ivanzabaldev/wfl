/** Webflow native pagination discovery on a feed page. Pure helpers, no network. */

export interface PageCount {
  current: number;
  total: number;
}

export interface PaginationInfo {
  /** Absolute URL of the next page, or `null` on the last (or only) page. */
  nextUrl: string | null;
  /** The generated `*_page` query parameter name, e.g. `a1b2c3_page`. */
  param: string | null;
  /** Parsed `.w-page-count`, or `null` when missing or unparsable. */
  count: PageCount | null;
}

/** Finds the query parameter whose name ends in `_page`. Never hardcode it: Webflow generates it. */
export function findPageParam(url: string): string | null {
  try {
    for (const name of new URL(url).searchParams.keys()) {
      if (name.endsWith('_page')) return name;
    }
  } catch {
    // invalid URL
  }
  return null;
}

/** Parses page-count text such as `"1 / 5"` or `"1/5"`. */
export function parsePageCount(text: string | null | undefined): PageCount | null {
  if (!text) return null;
  const parts = text.split('/');
  if (parts.length !== 2) return null;
  const current = Number(parts[0]?.trim());
  const total = Number(parts[1]?.trim());
  if (!Number.isInteger(current) || !Number.isInteger(total)) return null;
  if (current < 1 || total < 1 || current > total) return null;
  return { current, total };
}

/** Builds the URL of page `n`, keeping other query parameters of the feed URL. */
export function buildPageUrl(feedUrl: string, param: string, n: number): string {
  const url = new URL(feedUrl);
  url.searchParams.set(param, String(n));
  return url.href;
}

/** Reads the pagination controls of a parsed feed page. `pageUrl` resolves relative links. */
export function readPagination(doc: ParentNode, pageUrl: string): PaginationInfo {
  const next = doc.querySelector('.w-pagination-next');
  const href = next?.getAttribute('href');
  let nextUrl: string | null = null;
  if (href) {
    try {
      nextUrl = new URL(href, pageUrl).href;
    } catch {
      nextUrl = null;
    }
  }
  return {
    nextUrl,
    param: nextUrl ? findPageParam(nextUrl) : null,
    count: parsePageCount(doc.querySelector('.w-page-count')?.textContent),
  };
}
