import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKey, createFeedCache, loadWithCache } from '../../../src/data/cache';
import type { DataSource, Item } from '../../../src/data/source';
import { FEED_URL } from '../helpers';

const ITEMS: Item[] = [{ id: 'a', name: 'A' }, { id: 'b' }];
const FRESH: Item[] = [{ id: 'c' }];
const DATE_1 = '2026-11-01T00:00:00.000Z';
const DATE_2 = '2026-11-28T09:30:00.000Z';

let clock = 1_000_000;
const now = () => clock;

beforeEach(() => {
  localStorage.clear();
  clock = 1_000_000;
});

function cache(options: Parameters<typeof createFeedCache>[0] = {}) {
  return createFeedCache({ local: localStorage, idb: new IDBFactory(), now, ...options });
}

function source(items: Item[] = FRESH): DataSource & { load: ReturnType<typeof vi.fn> } {
  return { load: vi.fn(async () => items) };
}

describe('createFeedCache', () => {
  it('misses on an empty cache', async () => {
    expect(await cache().read(FEED_URL, DATE_1)).toBeNull();
  });

  it('hits fresh for the same publish date', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    expect(localStorage.getItem(cacheKey(FEED_URL, DATE_1))).not.toBeNull();
    expect(await c.read(FEED_URL, DATE_1)).toEqual({
      entry: { items: ITEMS, savedAt: clock },
      fresh: true,
    });
  });

  it('returns a stale hit for an older publish date', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    const hit = await c.read(FEED_URL, DATE_2);
    expect(hit?.fresh).toBe(false);
    expect(hit?.entry.items).toEqual(ITEMS);
  });

  it('deletes old publish dates on write', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    await c.write(FEED_URL, DATE_2, FRESH);
    expect(localStorage.getItem(cacheKey(FEED_URL, DATE_1))).toBeNull();
    expect((await c.read(FEED_URL, DATE_2))?.entry.items).toEqual(FRESH);
  });

  it('does not touch other feeds with a similar URL', async () => {
    const c = cache();
    await c.write(`${FEED_URL}-archive`, DATE_1, ITEMS);
    await c.write(FEED_URL, DATE_2, FRESH);
    expect((await c.read(`${FEED_URL}-archive`, DATE_1))?.fresh).toBe(true);
  });

  it('uses a 10-minute TTL without a publish date', async () => {
    const c = cache();
    await c.write(FEED_URL, null, ITEMS);
    clock += 9 * 60 * 1000;
    expect((await c.read(FEED_URL, null))?.fresh).toBe(true);
    clock += 2 * 60 * 1000;
    expect((await c.read(FEED_URL, null))?.fresh).toBe(false);
  });

  it('stores large payloads in IndexedDB instead of localStorage', async () => {
    const c = cache({ maxLocalBytes: 10 });
    await c.write(FEED_URL, DATE_1, ITEMS);
    expect(localStorage.length).toBe(0);
    expect(await c.read(FEED_URL, DATE_1)).toMatchObject({ fresh: true, entry: { items: ITEMS } });
  });

  it('moves an entry between backends without leaving a copy behind', async () => {
    const idb = new IDBFactory();
    await cache({ idb, maxLocalBytes: 10 }).write(FEED_URL, DATE_1, ITEMS);
    const c = cache({ idb });
    await c.write(FEED_URL, DATE_2, FRESH);
    expect(localStorage.getItem(cacheKey(FEED_URL, DATE_2))).not.toBeNull();
    expect(await cache({ idb, local: null }).read(FEED_URL, DATE_2)).toBeNull();
  });

  it('falls back to IndexedDB when localStorage throws on write (quota)', async () => {
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
      clear: () => undefined,
    } as Storage;
    const c = cache({ local: broken });
    await c.write(FEED_URL, DATE_1, ITEMS);
    expect((await c.read(FEED_URL, DATE_1))?.fresh).toBe(true);
  });

  it('behaves like an empty cache when every storage call throws', async () => {
    const throwing = new Proxy({} as Storage, {
      get: () => {
        throw new Error('SecurityError');
      },
    });
    const c = cache({ local: throwing, idb: null });
    await expect(c.write(FEED_URL, DATE_1, ITEMS)).resolves.toBeUndefined();
    await expect(c.read(FEED_URL, DATE_1)).resolves.toBeNull();
    await expect(c.clear(FEED_URL)).resolves.toBeUndefined();
  });

  it('ignores corrupted entries', async () => {
    localStorage.setItem(cacheKey(FEED_URL, DATE_1), '{not json');
    localStorage.setItem(cacheKey(FEED_URL, DATE_2), '{"foo":1}');
    expect(await cache().read(FEED_URL, DATE_1)).toBeNull();
  });

  it('clears every entry of a feed', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    await c.clear(FEED_URL);
    expect(await c.read(FEED_URL, DATE_1)).toBeNull();
  });
});

describe('loadWithCache', () => {
  it('loads from the network and stores on a miss', async () => {
    const c = cache();
    const s = source();
    const result = await loadWithCache({
      source: s,
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });
    expect(result).toEqual({ items: FRESH, from: 'network', revalidate: null });
    expect((await c.read(FEED_URL, DATE_1))?.fresh).toBe(true);
  });

  it('uses a fresh hit without fetching', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    const s = source();
    const result = await loadWithCache({
      source: s,
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });
    expect(result).toEqual({ items: ITEMS, from: 'cache', revalidate: null });
    expect(s.load).not.toHaveBeenCalled();
  });

  it('serves stale data, then revalidates and replaces the old entry', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    const s = source();
    const result = await loadWithCache({
      source: s,
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_2,
    });

    expect(result.items).toEqual(ITEMS);
    expect(result.from).toBe('cache');
    expect(s.load).not.toHaveBeenCalled();

    expect(await result.revalidate?.()).toEqual(FRESH);
    expect(await c.read(FEED_URL, DATE_2)).toMatchObject({ fresh: true, entry: { items: FRESH } });
    expect(localStorage.getItem(cacheKey(FEED_URL, DATE_1))).toBeNull();
  });

  it('skips the cache when it is disabled', async () => {
    const s = source();
    const result = await loadWithCache({
      source: s,
      cache: null,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });
    expect(result.from).toBe('network');
    expect(localStorage.length).toBe(0);
  });

  it('propagates network failures on a miss', async () => {
    const s: DataSource = { load: () => Promise.reject(new Error('offline')) };
    await expect(
      loadWithCache({ source: s, cache: cache(), feedUrl: FEED_URL, publishDate: DATE_1 }),
    ).rejects.toThrow('offline');
  });
});
