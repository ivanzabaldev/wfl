import { pMap } from './concurrency';
import { FeedError, fetchText, type FetchTextOptions } from './fetch';
import { buildPageUrl, readPagination } from './pagination';
import { dedupeById, parseItems, type ParseOptions } from './parse';
import type { DataSource, Item } from './source';

export interface FeedSourceOptions extends ParseOptions {
  /** Feed page URL (`wfl-feed`), absolute or relative to `baseUrl`. */
  url: string;
  /** Base for relative feed URLs. Defaults to `location.href`. */
  baseUrl?: string;
  /** Parallel page requests when the page count is known. Default 5. */
  concurrency?: number;
  /** Timeout, retries and an injectable `fetch` (tests). */
  fetch?: Omit<FetchTextOptions, 'signal'>;
}

/** Absolute feed URL, as used for requests and cache keys. */
export function resolveFeedUrl(url: string, baseUrl?: string): string {
  return new URL(url, baseUrl ?? location.href).href;
}

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/**
 * Loads every item from a Webflow feed page with native pagination (library-spec §3.2):
 * page 1 → discover the `*_page` param and page count → pages 2..N in parallel,
 * or, without a usable page count, follow "Next" links one by one.
 * Any page failing (after its retry) fails the whole load: partial data would give wrong
 * filters and counts, so the caller keeps the native list instead.
 */
export function createFeedSource(options: FeedSourceOptions): DataSource {
  const parseOptions: ParseOptions = {};
  if (options.key !== undefined) parseOptions.key = options.key;
  if (options.types !== undefined) parseOptions.types = options.types;
  const concurrency = options.concurrency ?? 5;

  return {
    async load(signal?: AbortSignal): Promise<Item[]> {
      const feedUrl = resolveFeedUrl(options.url, options.baseUrl);
      const get = (url: string) => fetchText(url, { ...options.fetch, signal });

      const first = parseHtml(await get(feedUrl));
      const pages: Item[][] = [parseItems(first, parseOptions)];
      const { nextUrl, param, count } = readPagination(first, feedUrl);

      if (nextUrl && param && count && count.total > 1) {
        const urls: string[] = [];
        for (let n = 2; n <= count.total; n++) urls.push(buildPageUrl(feedUrl, param, n));
        const rest = await pMap(
          urls,
          async (url) => parseItems(parseHtml(await get(url)), parseOptions),
          concurrency,
        );
        pages.push(...rest);
      } else if (nextUrl) {
        // Fallback: no usable page count. Follow "Next" links sequentially.
        const visited = new Set<string>([feedUrl]);
        let url: string | null = nextUrl;
        while (url && !visited.has(url)) {
          visited.add(url);
          const doc = parseHtml(await get(url));
          pages.push(parseItems(doc, parseOptions));
          url = readPagination(doc, url).nextUrl;
        }
      }

      if (signal?.aborted) throw new FeedError('abort', feedUrl, `Request aborted: ${feedUrl}`);
      return dedupeById(pages.flat());
    },
  };
}
