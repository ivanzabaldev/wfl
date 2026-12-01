/**
 * Item cache keyed by feed URL and site publish date (library-spec §3.3).
 *
 * Key: `wfl:v1:<feedUrl>:<publishDate>` (or `wfl:v1:<feedUrl>:ttl` when the publish date is unknown).
 * An entry is fresh only when its key matches AND it is younger than `maxAge`: single CMS items can
 * be published without changing the page's publish date, so the age limit bounds staleness.
 * Payloads under 2 MB go to localStorage, larger ones to IndexedDB. Every storage call is guarded:
 * a failing store (Safari private mode, quota, disabled storage) behaves like an empty cache.
 */
import type { DataSource, RawItem } from './source';

export const CACHE_VERSION = 'v1';
const TTL_SUFFIX = 'ttl';

/** Default `maxAge`: 10 minutes. */
export const DEFAULT_MAX_AGE = 10 * 60 * 1000;

/**
 * Parses `wfl-cache-max-age="<minutes>"` into milliseconds. `0` means "always revalidate".
 * Missing, empty, negative or non-numeric values give the default.
 */
export function parseMaxAge(attr: string | null | undefined): number {
  const value = attr?.trim();
  if (!value) return DEFAULT_MAX_AGE;
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60 * 1000 : DEFAULT_MAX_AGE;
}

export interface CacheEntry {
  items: RawItem[];
  savedAt: number;
}

export interface CacheHit {
  entry: CacheEntry;
  /**
   * `true`: same publish date and younger than `maxAge`.
   * `false`: too old or from another publish date; use it, but revalidate in the background.
   */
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
  write(feedUrl: string, publishDate: string | null, items: RawItem[]): Promise<void>;
  clear(feedUrl: string): Promise<void>;
}

export interface FeedCacheOptions {
  /** `null` disables the backend. Defaults to `window.localStorage` (if accessible). */
  local?: Storage | null;
  /** `null` disables the backend. Defaults to `window.indexedDB` (if accessible). */
  idb?: IDBFactory | null;
  /** Payloads at or above this size (bytes, UTF-16 estimate) go to IndexedDB. Default 2 MB. */
  maxLocalBytes?: number;
  /** Entries this old (ms) or older are stale, with or without a publish date. Default 10 minutes. */
  maxAge?: number;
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
  const maxAge = options.maxAge ?? DEFAULT_MAX_AGE;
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

      // A negative age means the clock moved back; treat the entry as stale so `maxAge` still holds.
      const age = now() - best.entry.savedAt;
      return { entry: best.entry, fresh: best.exact && age >= 0 && age < maxAge };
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

export interface RevalidateResult {
  items: RawItem[];
  /** `false` when the fresh items equal the cached ones: no re-render needed. */
  changed: boolean;
}

export interface LoadResult {
  items: RawItem[];
  from: 'network' | 'cache';
  /**
   * Set when the items came from a stale cache entry. Fetches fresh data and replaces the entry
   * (also when nothing changed, which renews its age). The caller re-renders only if `changed`.
   */
  revalidate: (() => Promise<RevalidateResult>) | null;
}

/** Cache-first loading with stale-while-revalidate (library-spec §3.3). */
export async function loadWithCache(options: LoadWithCacheOptions): Promise<LoadResult> {
  const { source, cache, feedUrl, publishDate, signal } = options;
  const fetchAndStore = async (): Promise<RawItem[]> => {
    const items = await source.load(signal);
    if (cache) await cache.write(feedUrl, publishDate, items);
    return items;
  };

  const hit = cache ? await cache.read(feedUrl, publishDate) : null;
  if (hit?.fresh) return { items: hit.entry.items, from: 'cache', revalidate: null };
  if (hit) {
    const cached = hit.entry.items;
    // Snapshot now: the caller owns `cached` and could mutate it before revalidation finishes.
    const before = JSON.stringify(cached);
    const revalidate = async (): Promise<RevalidateResult> => {
      const items = await fetchAndStore();
      return { items, changed: JSON.stringify(items) !== before };
    };
    return { items: cached, from: 'cache', revalidate };
  }
  return { items: await fetchAndStore(), from: 'network', revalidate: null };
}
