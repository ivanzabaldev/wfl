import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const FEED_URL = 'https://site.test/feeds/products';

export function fixture(name: string): string {
  return readFileSync(resolve(process.cwd(), 'tests/fixtures/feed', name), 'utf8');
}

export function feedPages(): Record<string, string> {
  return {
    [FEED_URL]: fixture('products-1.html'),
    [`${FEED_URL}?a1b2c3_page=2`]: fixture('products-2.html'),
    [`${FEED_URL}?a1b2c3_page=3`]: fixture('products-3.html'),
  };
}

/** Removes the `.w-page-count` element, forcing the sequential fallback. */
export function withoutPageCount(html: string): string {
  return html.replace(/<div[^>]*class="w-page-count"[^>]*>[^<]*<\/div>/, '');
}

export interface MockFetch {
  fetch: typeof fetch;
  calls: string[];
  maxInFlight: () => number;
}

/** A `fetch` that serves `pages` by URL; unknown URLs → 404. `failures` makes a URL fail N times. */
export function mockFetch(
  pages: Record<string, string>,
  failures: Record<string, number> = {},
): MockFetch {
  const calls: string[] = [];
  let inFlight = 0;
  let max = 0;
  const impl = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    inFlight++;
    max = Math.max(max, inFlight);
    await Promise.resolve();
    inFlight--;
    if ((failures[url] ?? 0) > 0) {
      failures[url] = (failures[url] ?? 0) - 1;
      return new Response('error', { status: 503 });
    }
    const body = pages[url];
    return body === undefined
      ? new Response('not found', { status: 404 })
      : new Response(body, { status: 200 });
  };
  return { fetch: impl as typeof fetch, calls, maxInFlight: () => max };
}
