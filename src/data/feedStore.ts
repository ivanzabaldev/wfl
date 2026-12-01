/** Feed sources shared by every list on the page. */
import { createFeedSource, resolveFeedUrl } from './feedSource';
import type { DataSource, RawItem } from './source';

export interface FeedStore {
  /** Lists that load the same feed at the same time share one set of requests. */
  source(feed: string): { url: string; source: DataSource };
}

export function createFeedStore(
  create: (url: string) => DataSource = (url) => createFeedSource({ url }),
): FeedStore {
  const sources = new Map<string, DataSource>();
  return {
    source(feed) {
      const url = resolveFeedUrl(feed);
      let shared = sources.get(url);
      if (!shared) {
        const inner = create(url);
        let inFlight: Promise<RawItem[]> | null = null;
        shared = {
          // No abort signal: one list going away must not cancel the load of another.
          load: () => {
            inFlight ??= inner.load().finally(() => (inFlight = null));
            return inFlight;
          },
        };
        sources.set(url, shared);
      }
      return { url, source: shared };
    },
  };
}
