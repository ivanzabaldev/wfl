/**
 * Item cache keyed by feed URL and site publish date (library-spec §3.3).
 *
 * Key: `wfl:v1:<feedUrl>:<publishDate>` (or `wfl:v1:<feedUrl>:ttl` when the publish date is unknown).
 * Payloads under 2 MB go to localStorage, larger ones to IndexedDB. Every storage call is guarded:
 * a failing store (Safari private mode, quota, disabled storage) behaves like an empty cache.
 */
import type { DataSource, Item } from './source';

export const CACHE_VERSION = 'v1';
const TTL_SUFFIX = 'ttl';

export interface CacheEntry {
  items: Item[];
  savedAt: number;
}

export interface CacheHit {
  entry: CacheEntry;
  /** `true`: current publish date (or TTL not expired). `false`: stale, revalidate in background. */
  fresh: boolean;
}

/** Minimal async key-value store; both backends implement it. */
export interface KeyValueStore {
  get(key: string): Promise<CacheEntry | undefined>;
  set(key: string, entry: CacheEntry): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface FeedCache {
  read(feedUrl: string, publishDate: string | null): Promise<CacheHit | null>;
  write(feedUrl: string, publishDate: string | null, items: Item[]): Promise<void>;
  clear(feedUrl: string): Promise<void>;
}

export interface FeedCacheOptions {
  /** `null` disables the backend. Defaults to `window.localStorage` (if accessible). */
  local?: Storage | null;
  /** `null` disables the backend. Defaults to `window.indexedDB` (if accessible). */
  idb?: IDBFactory | null;
  /** Payloads at or above this size (bytes, UTF-16 estimate) go to IndexedDB. Default 2 MB. */
  maxLocalBytes?: number;
  /** Lifetime when the publish date is unknown. Default 10 minutes. */
  ttl?: number;
  now?: () => number;
}

export function cachePrefix(feedUrl: string): string {
  return `wfl:${CACHE_VERSION}:${feedUrl}:`;
}

export function cacheKey(feedUrl: string, publishDate: string | null): string {
  return cachePrefix(feedUrl) + (publishDate ?? TTL_SUFFIX);
}

function isEntry(value: unknown): value is CacheEntry {
  const v = value as CacheEntry | null;
  return !!v && Array.isArray(v.items) && typeof v.savedAt === 'number';
}

export function localStore(storage: Storage): KeyValueStore {
  return {
    get: async (key) => {
      const raw = storage.getItem(key);
      if (raw === null) return undefined;
      const parsed: unknown = JSON.parse(raw);
      return isEntry(parsed) ? parsed : undefined;
    },
    set: async (key, entry) => storage.setItem(key, JSON.stringify(entry)),
    delete: async (key) => storage.removeItem(key),
    keys: async () => {
      const out: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k !== null) out.push(k);
      }
      return out;
    },
  };
}

const IDB_NAME = 'wfl';
const IDB_STORE = 'cache';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function idbStore(factory: IDBFactory): KeyValueStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!db) {
      const req = factory.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      db = request(req);
      db.catch(() => (db = null));
    }
    return db;
  };
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    request(fn((await open()).transaction(IDB_STORE, mode).objectStore(IDB_STORE)));

  return {
    get: async (key) => {
      const value: unknown = await run('readonly', (s) => s.get(key));
      return isEntry(value) ? value : undefined;
    },
    set: async (key, entry) => {
      await run('readwrite', (s) => s.put(entry, key));
    },
    delete: async (key) => {
      await run('readwrite', (s) => s.delete(key));
    },
    keys: async () => (await run('readonly', (s) => s.getAllKeys())).map(String),
  };
}

/** Runs a storage call; any exception becomes `fallback`. */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function defaultLocal(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function defaultIdb(): IDBFactory | null {
  try {
    return typeof indexedDB === 'undefined' ? null : indexedDB;
  } catch {
    return null;
  }
}

export function createFeedCache(options: FeedCacheOptions = {}): FeedCache {
  const local = options.local === undefined ? defaultLocal() : options.local;
  const idb = options.idb === undefined ? defaultIdb() : options.idb;
  const stores: KeyValueStore[] = [];
  const localKv = local ? localStore(local) : null;
  const idbKv = idb ? idbStore(idb) : null;
  if (localKv) stores.push(localKv);
  if (idbKv) stores.push(idbKv);

  const maxLocalBytes = options.maxLocalBytes ?? 2 * 1024 * 1024;
  const ttl = options.ttl ?? 10 * 60 * 1000;
  const now = options.now ?? Date.now;

  /** All keys of this feed across both stores, with the store that holds each. */
  const feedKeys = async (feedUrl: string) => {
    const prefix = cachePrefix(feedUrl);
    const found: Array<{ key: string; store: KeyValueStore }> = [];
    for (const store of stores) {
      for (const key of await safe(() => store.keys(), [])) {
        if (key.startsWith(prefix)) found.push({ key, store });
      }
    }
    return found;
  };

  return {
    async read(feedUrl, publishDate) {
      const wanted = cacheKey(feedUrl, publishDate);
      let best: { entry: CacheEntry; exact: boolean } | null = null;

      for (const { key, store } of await feedKeys(feedUrl)) {
        const entry = await safe(() => store.get(key), undefined);
        if (!entry) continue;
        const exact = key === wanted;
        if (exact || !best || (!best.exact && entry.savedAt > best.entry.savedAt)) {
          best = { entry, exact };
        }
        if (exact) break;
      }
      if (!best) return null;

      const fresh = best.exact && (publishDate !== null || now() - best.entry.savedAt < ttl);
      return { entry: best.entry, fresh };
    },

    async write(feedUrl, publishDate, items) {
      const key = cacheKey(feedUrl, publishDate);
      const entry: CacheEntry = { items, savedAt: now() };
      const bytes = JSON.stringify(entry).length * 2;

      const targets = bytes < maxLocalBytes ? [localKv, idbKv] : [idbKv];
      let saved: KeyValueStore | null = null;
      for (const store of targets) {
        if (!store) continue;
        if (await safe(() => store.set(key, entry).then(() => true), false)) {
          saved = store;
          break;
        }
      }
      // Remove every other entry of this feed (old publish dates, the other backend's copy).
      for (const old of await feedKeys(feedUrl)) {
        if (old.key === key && old.store === saved) continue;
        await safe(() => old.store.delete(old.key), undefined);
      }
    },

    async clear(feedUrl) {
      for (const { key, store } of await feedKeys(feedUrl)) {
        await safe(() => store.delete(key), undefined);
      }
    },
  };
}

export interface LoadWithCacheOptions {
  source: DataSource;
  /** `null` when caching is disabled (`wfl-cache="false"`). */
  cache: FeedCache | null;
  feedUrl: string;
  publishDate: string | null;
  signal?: AbortSignal;
}

export interface LoadResult {
  items: Item[];
  from: 'network' | 'cache';
  /**
   * Set when the items came from a stale cache entry. Fetches fresh data, stores it and returns it;
   * the caller re-renders if the data changed (stale-while-revalidate).
   */
  revalidate: (() => Promise<Item[]>) | null;
}

/** Cache-first loading with stale-while-revalidate (library-spec §3.3). */
export async function loadWithCache(options: LoadWithCacheOptions): Promise<LoadResult> {
  const { source, cache, feedUrl, publishDate, signal } = options;
  const fetchAndStore = async (): Promise<Item[]> => {
    const items = await source.load(signal);
    if (cache) await cache.write(feedUrl, publishDate, items);
    return items;
  };

  const hit = cache ? await cache.read(feedUrl, publishDate) : null;
  if (hit?.fresh) return { items: hit.entry.items, from: 'cache', revalidate: null };
  if (hit) return { items: hit.entry.items, from: 'cache', revalidate: fetchAndStore };
  return { items: await fetchAndStore(), from: 'network', revalidate: null };
}
