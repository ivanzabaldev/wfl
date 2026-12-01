import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cacheKey,
  createFeedCache,
  DEFAULT_MAX_AGE,
  loadWithCache,
  parseMaxAge,
} from '../../../src/data/cache';
import type { DataSource, RawItem } from '../../../src/data/source';
import { FEED_URL } from '../helpers';

const ITEMS: RawItem[] = [{ id: 'a', name: 'A' }, { id: 'b' }];
const FRESH: RawItem[] = [{ id: 'c' }];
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

function source(items: RawItem[] = FRESH): DataSource & { load: ReturnType<typeof vi.fn> } {
  return { load: vi.fn(async () => items) };
}

describe('parseMaxAge', () => {
  it.each([
    ['5', 5 * 60 * 1000],
    [' 0.5 ', 30 * 1000],
    ['0', 0],
  ])('converts %j minutes to milliseconds', (attr, expected) => {
    expect(parseMaxAge(attr)).toBe(expected);
  });

  it.each([null, undefined, '', '  ', '-1', 'abc', 'Infinity'])(
    'uses 10 minutes for %j',
    (attr) => {
      expect(parseMaxAge(attr)).toBe(DEFAULT_MAX_AGE);
      expect(DEFAULT_MAX_AGE).toBe(600_000);
    },
  );
});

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

  it.each([DATE_1, null])('expires after maxAge (publish date: %j)', async (date) => {
    const c = cache();
    await c.write(FEED_URL, date, ITEMS);
    clock += DEFAULT_MAX_AGE - 1;
    expect((await c.read(FEED_URL, date))?.fresh).toBe(true);
    clock += 1;
    expect(await c.read(FEED_URL, date)).toMatchObject({ fresh: false, entry: { items: ITEMS } });
  });

  it('respects a custom maxAge, and 0 is never fresh', async () => {
    const c = cache({ maxAge: 1000 });
    await c.write(FEED_URL, DATE_1, ITEMS);
    expect((await cache({ maxAge: 0 }).read(FEED_URL, DATE_1))?.fresh).toBe(false);
    clock += 999;
    expect((await c.read(FEED_URL, DATE_1))?.fresh).toBe(true);
    clock += 1;
    expect((await c.read(FEED_URL, DATE_1))?.fresh).toBe(false);
  });

  it('is stale for a young entry from another publish date', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    clock += 1;
    expect((await c.read(FEED_URL, DATE_2))?.fresh).toBe(false);
  });

  it('treats an entry saved in the future as stale (clock moved back)', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    clock -= 1;
    expect((await c.read(FEED_URL, DATE_1))?.fresh).toBe(false);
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

    expect(await result.revalidate?.()).toEqual({ items: FRESH, changed: true });
    expect(await c.read(FEED_URL, DATE_2)).toMatchObject({ fresh: true, entry: { items: FRESH } });
    expect(localStorage.getItem(cacheKey(FEED_URL, DATE_1))).toBeNull();
  });

  it('revalidates an expired entry of the same publish date and renews its age', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    clock += DEFAULT_MAX_AGE;
    const s = source(structuredClone(ITEMS));
    const result = await loadWithCache({
      source: s,
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });

    expect(result.from).toBe('cache');
    expect(s.load).not.toHaveBeenCalled();
    expect(await result.revalidate?.()).toEqual({ items: ITEMS, changed: false });
    expect(await c.read(FEED_URL, DATE_1)).toMatchObject({
      fresh: true,
      entry: { savedAt: clock },
    });
  });

  it('reports a single edited item as changed, even if the caller mutated its copy', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    clock += DEFAULT_MAX_AGE;
    const edited: RawItem[] = [{ id: 'a', name: 'A2' }, { id: 'b' }];
    const result = await loadWithCache({
      source: source(edited),
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });
    Object.assign(result.items[0] as RawItem, { name: 'A2' });
    expect(await result.revalidate?.()).toEqual({ items: edited, changed: true });
  });

  it('keeps the old entry when revalidation fails', async () => {
    const c = cache();
    await c.write(FEED_URL, DATE_1, ITEMS);
    clock += DEFAULT_MAX_AGE;
    const result = await loadWithCache({
      source: { load: () => Promise.reject(new Error('offline')) },
      cache: c,
      feedUrl: FEED_URL,
      publishDate: DATE_1,
    });
    await expect(result.revalidate?.()).rejects.toThrow('offline');
    expect(await c.read(FEED_URL, DATE_1)).toMatchObject({ fresh: false, entry: { items: ITEMS } });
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
