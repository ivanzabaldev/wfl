/** Runs one list: a fixed pipeline from configuration to the first render, then updates. */
import type { ListConfig } from './config';
import { createFeedCache, loadWithCache } from './data/cache';
import type { FeedStore } from './data/feedStore';
import { combine } from './data/combine';
import { toItems } from './data/parse';
import { camelCase, type Item, type RawItem, type TypeHints } from './data/source';
import { createEngine } from './engine';
import { normalizeText } from './engine/normalize';
import { normalizeSort, parseSort } from './engine/sort';
import {
  emptyState,
  type Engine,
  type FilterState,
  type QueryResult,
  type RangeValue,
} from './engine/types';
import { createScope } from './scope';
import { createStore } from './state/store';
import { buildSearch, readUrlState, type UrlSchema } from './state/url';
import { createControls } from './ui/controls';
import { createOptionLists, prepareOptionLists, syncFacets } from './ui/facets';
import { createPagination, type Pagination } from './ui/pagination';
import { createRenderer } from './ui/render';
import {
  createSelectedLabels,
  createTags,
  syncCounts,
  syncVisibility,
  type ActiveTag,
  type Status,
} from './ui/states';
import { parseCondition } from './utils/condition';
import { createLogger } from './utils/debug';
import { attr, findAll, setVisible } from './utils/dom';
import { formatValue } from './utils/format';
import { readPublishDate } from './webflow/publishDate';
import { scheduleReinit } from './webflow/reinit';

export type WflEvent = 'ready' | 'change' | 'render' | 'error';

/** Passed to `on()` callbacks and as `event.detail` of the DOM events. */
export interface WflEventDetail {
  instance: Instance;
  /** `render` only. */
  added?: HTMLElement[];
  removed?: HTMLElement[];
  /** `error` only. */
  error?: unknown;
}

export interface Instance {
  readonly name: string;
  /** The `[wfl-list]` element. */
  readonly element: HTMLElement;
  /** All items (after `wfl-where`). */
  readonly items: readonly Item[];
  /** Filtered and sorted items, before pagination. */
  readonly results: readonly Item[];
  /** A copy of the current state. */
  readonly state: FilterState;
  setFilter(field: string, values: string[]): void;
  setRange(field: string, range: RangeValue): void;
  setSearch(text: string): void;
  /** Clears one field (or `search`), or everything except the sort order. */
  clear(field?: string): void;
  setSort(spec: string): void;
  goTo(page: number): void;
  /** Fetches the feed again, ignoring the cache. Never rejects; see the `error` event. */
  refresh(): Promise<void>;
  /** Returns an unsubscribe function. A late `ready` listener is still called. */
  on(event: WflEvent, callback: (detail: WflEventDetail) => void): () => void;
  /** Removes all listeners. The cards stay as they are. */
  destroy(): void;
}

export interface InstanceOptions {
  element: HTMLElement;
  config: ListConfig;
  /** `true` when this is the only list on the page. */
  solo: boolean;
  feeds: FeedStore;
}

type HistoryMode = 'push' | 'replace' | 'none';

function copyState(state: FilterState): FilterState {
  const values: FilterState['values'] = {};
  for (const [key, list] of Object.entries(state.values)) values[key] = [...list];
  const ranges: FilterState['ranges'] = {};
  for (const [field, range] of Object.entries(state.ranges)) ranges[field] = { ...range };
  return { ...state, values, ranges };
}

/** Equal for states that mean the same, e.g. `{}` and `{ color: [] }`. */
function signature(state: FilterState): string {
  const active = <T>(record: Record<string, T>, isSet: (value: T) => boolean) =>
    Object.entries(record)
      .filter(([, value]) => isSet(value))
      .sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([
    active(state.values, (v) => v.length > 0),
    active(state.ranges, (r) => !!(r.min || r.max)).map(([f, r]) => [f, r.min, r.max]),
    state.search.trim(),
    state.sort,
    state.page,
  ]);
}

export function createInstance(options: InstanceOptions): {
  instance: Instance;
  start(): Promise<void>;
} {
  const { element, config, solo, feeds } = options;
  const { name, mode, locale } = config;
  const log = createLogger(name);
  const abort = new AbortController();
  const { signal } = abort;

  // 1. Markup. The template is copied first, before anything can change the first card.
  const renderer = createRenderer({
    list: element,
    name,
    key: config.key,
    locale,
    feeds: config.feeds.length,
  });
  const scope = createScope(name, solo, (el) => renderer.isInCard(el));
  const pageSize = config.pageSize ?? (renderer.initialCount || 12);
  const where = parseCondition(config.where);

  let items: Item[] = [];
  let query: QueryResult = { results: [], count: () => 0 };
  let engine: Engine | null = null;
  let types: TypeHints = config.types;
  let pagination: Pagination | null = null;
  let failed = false;
  let ready = false;
  /** Increases with every new item set, so a slow background request cannot replace newer data. */
  let version = 0;
  let frame = 0;
  let focusAfterRender: 'page' | 'more' | null = null;
  let firstNewCard: HTMLElement | null = null;

  const listeners = new Map<WflEvent, Set<(detail: WflEventDetail) => void>>();
  function emit(event: WflEvent, extra: Omit<WflEventDetail, 'instance'> = {}): void {
    const detail: WflEventDetail = { instance, ...extra };
    for (const listener of [...(listeners.get(event) ?? [])]) {
      try {
        listener(detail);
      } catch (error) {
        log.error(`error in a "${event}" listener`, error);
      }
    }
    element.dispatchEvent(new CustomEvent(`wfl:${event}`, { detail, bubbles: true }));
  }

  function fail(message: string, error: unknown): void {
    log.error(message, error);
    emit('error', { error });
  }

  // 2. Controls, disabled until the data is ready.
  const store = createStore<FilterState>(emptyState());
  const controls = createControls({
    scope,
    signal,
    getState: store.get,
    update: (change, typing) => update(change, typing ? 'replace' : 'push'),
    clear: (field) => clear(field),
    defaultSort: config.sort,
    warn: log.hint,
  });
  prepareOptionLists(scope);
  controls.scan();
  const optionLists = createOptionLists(scope, log.hint);
  controls.scan();
  const tags = createTags(scope, log.hint);
  const selectedLabels = createSelectedLabels(scope);

  const defaults = { ...emptyState(), sort: config.sort };
  controls.addDefaults(defaults);

  // 3. State from the URL.
  const schema = (): UrlSchema => ({
    prefix: solo ? '' : name,
    filters: [...controls.defs.keys()],
    ranges: [...controls.ranges],
  });
  const readState = () =>
    config.url ? readUrlState(location.search, schema(), defaults) : copyState(defaults);
  store.set(readState());

  function writeUrl(history: HistoryMode): void {
    if (!config.url || history === 'none') return;
    const search = buildSearch(location.search, schema(), store.get(), defaults);
    if (search === location.search) return;
    const url = location.pathname + search + location.hash;
    try {
      if (history === 'push') window.history.pushState(null, '', url);
      else window.history.replaceState(window.history.state, '', url);
    } catch (error) {
      // Sandboxed previews and Safari's rate limit. The list itself keeps working.
      log.hint(`could not update the URL: ${String(error)}`);
    }
  }

  const pageCount = () =>
    mode === 'all' ? 1 : Math.max(1, Math.ceil(query.results.length / pageSize));

  function runQuery(): void {
    if (!engine) return;
    const start = performance.now();
    const state = store.get();
    query = engine.query(state);
    log.time('query', start);
    const page = Math.min(Math.max(1, state.page), pageCount());
    if (page !== state.page) store.set({ ...state, page });
  }

  /** Single entry point for state changes. */
  function apply(next: FilterState, history: HistoryMode): void {
    const before = signature(store.get());
    store.set(next);
    if (!engine) return; // The first render will use it.
    runQuery();
    // Render even if nothing changed: a control may show something the state rejected.
    scheduleRender();
    if (signature(store.get()) === before) return;
    writeUrl(history);
    emit('change');
  }

  function update(
    change: (state: FilterState) => void,
    history: HistoryMode,
    keepPage = false,
  ): void {
    if (signal.aborted) return;
    const next = copyState(store.get());
    change(next);
    if (!keepPage) next.page = 1;
    apply(next, history);
  }

  function clear(field?: string): void {
    update((state) => {
      if (!field) {
        state.values = {};
        state.ranges = {};
        state.search = '';
        return;
      }
      for (const def of controls.defs.values()) {
        if (def.field === field || def.key === field) state.values[def.key] = [];
      }
      Reflect.deleteProperty(state.ranges, field);
      if (field === 'search') state.search = '';
    }, 'push');
  }

  function goTo(page: number): void {
    if (Number.isFinite(page)) {
      const history = mode === 'pages' ? 'push' : 'replace';
      update((state) => (state.page = Math.max(1, Math.floor(page))), history, true);
    }
  }

  function activeTags(): ActiveTag[] {
    const state = store.get();
    const out: ActiveTag[] = [];
    for (const { key, field } of controls.defs.values()) {
      for (const value of state.values[key] ?? []) {
        const remove = () =>
          update((s) => {
            s.values[key] = (s.values[key] ?? []).filter((v) => v !== value);
          }, 'push');
        out.push({ label: controls.labelOf(key, value), field, remove });
      }
    }
    for (const [field, { min, max }] of Object.entries(state.ranges)) {
      if (!min && !max) continue;
      const label = min && max ? `${min} – ${max}` : min ? `≥ ${min}` : `≤ ${max ?? ''}`;
      out.push({ label, field, remove: () => update((s) => (s.ranges[field] = {}), 'push') });
    }
    if (state.search.trim()) {
      const remove = () => update((s) => (s.search = ''), 'push');
      out.push({ label: state.search.trim(), field: 'search', remove });
    }
    return out;
  }

  function visibleItems(): Item[] {
    const { page } = store.get();
    if (mode === 'all') return query.results;
    const start = mode === 'pages' ? (page - 1) * pageSize : 0;
    return query.results.slice(start, page * pageSize);
  }

  function syncStatus(active: number): void {
    const statuses = new Set<Status>([active ? 'filtered' : 'unfiltered']);
    if (failed) statuses.add('error');
    else if (!engine) statuses.add('loading');
    else {
      statuses.add('ready');
      statuses.add(query.results.length ? 'results' : 'empty');
    }
    // For custom CSS, e.g. [wfl-state~="loading"] { opacity: 0.5 }
    element.setAttribute('wfl-state', [...statuses].join(' '));
    if (statuses.has('loading')) element.setAttribute('aria-busy', 'true');
    else element.removeAttribute('aria-busy');
    syncVisibility(scope, statuses);
  }

  function syncRangeOutputs(): void {
    for (const el of scope.all('[wfl-range-output]')) {
      const [rawField = '', side] = attr(el, 'wfl-range-output').split(':');
      const field = camelCase(rawField);
      const bound = side?.trim() === 'max' ? 'max' : 'min';
      const value =
        store.get().ranges[field]?.[bound] ?? engine?.extent(field)?.[bound === 'min' ? 0 : 1];
      const isDate = engine?.typeOf(field) === 'date';
      const format = attr(el, 'wfl-format') || (isDate ? 'date' : '');
      el.textContent = formatValue(value, format, locale);
    }
  }

  function focusResult(): void {
    const target = focusAfterRender;
    focusAfterRender = null;
    if (!target) return;
    const heading = target === 'page' ? scope.all('[wfl-heading]')[0] : undefined;
    const el = heading ?? (target === 'page' ? renderer.firstCard() : firstNewCard);
    if (el) {
      if (!el.matches('a[href], button, [tabindex]')) el.tabIndex = -1;
      el.focus({ preventScroll: true });
    }
    if (target !== 'page' || !config.scroll) return;
    const anchor = scope.all('[wfl-scroll-anchor]')[0] ?? element;
    if (anchor.getBoundingClientRect().top >= 0) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    anchor.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  }
  /** Writes the current state to the DOM. Throws when the cards cannot be created. */
  function draw(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!engine || signal.aborted) return;
    const start = performance.now();
    const state = store.get();
    const visible = visibleItems();
    const result = renderer.render(visible);
    const active = activeTags();
    const pages = pageCount();
    const first = mode === 'pages' ? (state.page - 1) * pageSize : 0;

    controls.sync(state);
    syncFacets(controls.filters, query.count, totalWithout, (key, value) =>
      (state.values[key] ?? []).some((v) => normalizeText(v) === normalizeText(value)),
    );
    syncRangeOutputs();
    selectedLabels.sync((what) =>
      what === 'sort'
        ? controls.sortLabel(state.sort)
        : active
            .filter((tag) => tag.field === what)
            .map((tag) => tag.label)
            .join(', '),
    );
    tags.sync(active);
    syncCounts(
      scope,
      {
        results: query.results.length,
        total: items.length,
        shown: visible.length,
        from: visible.length ? first + 1 : 0,
        to: first + visible.length,
        page: state.page,
        pages,
        active: active.length,
      },
      locale,
    );
    syncStatus(active.length);
    pagination?.sync(state.page, pages);
    firstNewCard = result.added[0] ?? null;
    focusResult();
    log.time(`render (${result.added.length} added, ${result.removed.length} removed)`, start);

    if (result.added.length) {
      scheduleReinit(config.reinit, (error) => log.error('Webflow re-init failed', error));
    }
    emit('render', { added: result.added, removed: result.removed });
  }

  function scheduleRender(): void {
    if (!frame) frame = requestAnimationFrame(() => guard('could not render', draw));
  }

  /** Results when a filter's own selection is ignored: the count of its "All" option. */
  function totalWithout(key: string): number {
    if (!engine) return 0;
    const state = copyState(store.get());
    state.values[key] = [];
    return engine.query(state).results.length;
  }

  function buildEngine(): void {
    const start = performance.now();
    engine = createEngine(items, {
      filters: [...controls.defs.values()],
      searchFields: [...controls.searchFields],
      types,
      locale,
    });
    log.time('index', start);
  }

  /** One array of raw items per source (feed or Collection List), merged in order. */
  function setRawItems(raws: readonly (readonly RawItem[])[]): void {
    version++;
    const start = performance.now();
    types = { ...config.types, ...controls.types };
    const combined = combine(
      raws.map((raw) =>
        toItems(raw, {
          key: config.key,
          types,
          onWarning: ({ itemId, field, type, value }) =>
            log.hint(`item "${itemId}": "${value}" is not a valid ${type} (field "${field}")`),
        }),
      ),
    );
    items = combined.items.filter(where);
    log.time(`prepare ${items.length} items`, start);

    renderer.setItems(items, types, combined);
    buildEngine();
    if (engine) {
      if (optionLists.sync(engine.distinct)) controls.scan();
      controls.setExtents(engine.extent, engine.typeOf);
    }
    if (log.enabled) checkConfig();
    runQuery();
  }

  /** Debug mode: reports names that do not match the data. */
  function checkConfig(): void {
    if (!items.length) {
      log.hint('no items found; check wfl-feed, the wfl-item elements and their data-id');
      return;
    }
    const known = new Set(items.flatMap((item) => Object.keys(item)));
    const check = (what: string, fields: Iterable<string>) => {
      for (const field of fields) {
        if (field !== '*' && !known.has(field)) {
          log.hint(`${what} field "${field}" not found in items`);
        }
      }
    };
    check(
      'filter',
      [...controls.defs.values()].map((def) => def.field),
    );
    check('range', controls.ranges);
    check('search', controls.searchFields);
    check(
      'sort',
      parseSort(config.sort).map((s) => s.field),
    );
    check('card', renderer.templateFields);
    if (config.feeds.length && renderer.unkeyed) {
      log.hint(
        `${renderer.unkeyed} card(s) have no data-id; they cannot be reused and will be rebuilt`,
      );
    }
    if (
      !config.feeds.length &&
      element.querySelector('.w-pagination-next') &&
      !renderedControls()
    ) {
      log.hint('without wfl-feed only the items of the first page are used');
    }
  }

  const renderedControls = () => scope.all('[wfl-more], [wfl-page-next]').length > 0;

  /** Native pagination would leave the page, unless the designer reuses it as wfl controls. */
  function hideNativePagination(): void {
    const roots = new Set([
      renderer.container.closest('.w-dyn-list') ?? element,
      ...renderer.roots,
    ]);
    const ours = '[wfl-more], [wfl-pagination], [wfl-page-prev], [wfl-page-next]';
    for (const root of roots) {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>('.w-pagination-wrapper'))) {
        if (renderer.isInCard(el) || el.matches(ours) || el.querySelector(ours)) continue;
        setVisible(el, false);
      }
    }
    // An empty collection shows its own "No items found"; the merged list has wfl-empty.
    if (renderer.roots.length > 1) {
      for (const el of findAll(element, '.w-dyn-empty')) {
        if (!renderer.isInCard(el)) setVisible(el, false);
      }
    }
  }

  /** Shows freshly loaded items. If that fails the first time, the page stays as it was. */
  function present(raws: readonly (readonly RawItem[])[]): void {
    try {
      setRawItems(raws);
      failed = false;
      controls.setBusy(false);
      draw();
    } catch (error) {
      if (!ready) {
        engine = null;
        controls.setBusy(true);
      }
      throw error;
    }
    if (ready) return;

    // Bound only now: until the list works, native pagination links must keep working.
    pagination = createPagination({
      scope,
      signal,
      mode,
      margin: config.infiniteMargin,
      lastCard: renderer.lastCard,
      getPage: () => store.get().page,
      goTo(page) {
        focusAfterRender = 'page';
        goTo(page);
      },
      more(byUser) {
        if (store.get().page >= pageCount()) return;
        focusAfterRender = byUser ? 'more' : null;
        goTo(store.get().page + 1);
      },
    });
    pagination.sync(store.get().page, pageCount());
    hideNativePagination();
    if (config.url) {
      window.addEventListener('popstate', () => apply(readState(), 'none'), { signal });
    }
    ready = true;
    log.time('ready', startedAt);
    emit('ready');
  }

  const startedAt = performance.now();

  async function load(): Promise<void> {
    if (!config.feeds.length) {
      present(renderer.readPageItems());
      return;
    }
    const start = performance.now();
    const cache = config.cache ? createFeedCache({ maxAge: config.maxAge }) : null;
    const publishDate = readPublishDate();
    // Feeds load in parallel; if one fails, the native list stays as it is.
    const loaded = await Promise.all(
      config.feeds.map((feed) => {
        const { url, source } = feeds.source(feed);
        return loadWithCache({ source, cache, feedUrl: url, publishDate });
      }),
    );
    if (signal.aborted) return;
    const total = loaded.reduce((sum, l) => sum + l.items.length, 0);
    log.time(`load ${total} items from ${loaded.map((l) => l.from).join(', ')}`, start);
    // `refresh()` may have finished first with newer data.
    if (version === 0) present(loaded.map((l) => l.items));

    if (!loaded.some((l) => l.revalidate)) return;
    const before = version;
    Promise.all(
      loaded.map((l) => (l.revalidate ? l.revalidate() : { items: l.items, changed: false })),
    ).then(
      (results) => {
        const changed = results.some((r) => r.changed);
        log.time(`revalidated, ${changed ? 'changed' : 'unchanged'}`, start);
        if (!changed || version !== before || signal.aborted) return;
        guard('could not apply the updated items', () => {
          setRawItems(results.map((r) => r.items));
          scheduleRender();
          emit('change');
        });
      },
      (error: unknown) => fail('could not refresh the cached items', error),
    );
  }

  function guard(message: string, run: () => void): void {
    try {
      run();
    } catch (error) {
      fail(message, error);
    }
  }

  const instance: Instance = {
    name,
    element,
    get items() {
      return items;
    },
    get results() {
      return query.results;
    },
    get state() {
      return copyState(store.get());
    },
    setFilter(field, values) {
      guard('setFilter failed', () => {
        const key = controls.defs.has(field) ? field : camelCase(field);
        if (!controls.defs.has(key)) {
          // A filter driven only by custom code.
          controls.defs.set(key, { key, field: key, op: 'eq', match: 'any' });
          if (engine) buildEngine();
        }
        update((state) => (state.values[key] = values.map(String)), 'push');
      });
    },
    setRange(field, { min, max }) {
      guard('setRange failed', () => {
        const key = camelCase(field);
        controls.ranges.add(key);
        update((state) => {
          state.ranges[key] = {
            ...(min !== undefined && min !== '' ? { min: String(min) } : {}),
            ...(max !== undefined && max !== '' ? { max: String(max) } : {}),
          };
        }, 'push');
      });
    },
    setSearch: (text) =>
      guard('setSearch failed', () => update((state) => (state.search = text), 'replace')),
    clear: (field) =>
      guard('clear failed', () => {
        controls.flush();
        clear(field && camelCase(field));
      }),
    setSort: (spec) =>
      guard('setSort failed', () => update((state) => (state.sort = normalizeSort(spec)), 'push')),
    goTo: (page) => guard('goTo failed', () => goTo(page)),

    async refresh() {
      if (!config.feeds.length || signal.aborted) return;
      try {
        const fresh = await Promise.all(
          config.feeds.map(async (feed) => {
            const { url, source } = feeds.source(feed);
            const raw = await source.load();
            return { url, raw };
          }),
        );
        if (signal.aborted) return;
        if (config.cache) {
          const cache = createFeedCache();
          const publishDate = readPublishDate();
          await Promise.all(fresh.map(({ url, raw }) => cache.write(url, publishDate, raw)));
        }
        present(fresh.map((f) => f.raw));
        emit('change');
      } catch (error) {
        fail('could not refresh', error);
      }
    },

    on(event, callback) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(callback);
      if (event === 'ready' && ready) {
        queueMicrotask(() => {
          if (set.has(callback)) guard('error in a "ready" listener', () => callback({ instance }));
        });
      }
      return () => set.delete(callback);
    },

    destroy() {
      controls.setBusy(false);
      abort.abort();
      cancelAnimationFrame(frame);
      listeners.clear();
    },
  };

  return {
    instance,
    async start() {
      // The first Collection List, and the others merged into it.
      const hidden = [...new Set([renderer.container, ...renderer.roots.slice(1)])];
      const visibility = hidden.map((el) => el.style.visibility);
      try {
        controls.setBusy(true);
        controls.sync(store.get());
        syncStatus(activeTags().length);
        // A filtered link must not flash the unfiltered first page. Layout is kept.
        if (config.feeds.length && signature(store.get()) !== signature(defaults)) {
          for (const el of hidden) el.style.visibility = 'hidden';
        }
        await load();
      } catch (error) {
        if (signal.aborted) return;
        // Controls stay disabled (there is nothing to filter), but nothing is loading any more.
        failed = !ready;
        fail('could not load the list; keeping the original cards', error);
        guard('could not show the error state', () => syncStatus(activeTags().length));
        for (const root of scope.all('[wfl-filters]')) root.removeAttribute('aria-busy');
      } finally {
        hidden.forEach((el, i) => (el.style.visibility = visibility[i] ?? ''));
      }
    },
  };
}
