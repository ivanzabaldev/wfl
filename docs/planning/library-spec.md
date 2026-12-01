# Library spec — `wfl` (Webflow List)

Source of truth for what to build. Written on the planning side; see `CLAUDE.md` for how this file is maintained.

- **Working name:** `wfl` (Webflow List). Attribute prefix: `wfl-`.
- **Runtime:** browser only. No backend. Keep an adapter seam so a Webflow Cloud JSON endpoint can be added later.
- **Current data size:** about 100 CMS items. The design must still have **no item ceiling**.
- Related: `hosting-and-release.md`, `webflow-setup-and-seo.md`.

---

## 1. Goals and non-goals

### Goals
1. **Stability first.** Deterministic init order, no race conditions, no dependency on other list scripts.
2. **Fast loading.** Load all items from a lightweight feed page using native Webflow pagination; parallel requests; cache invalidated on publish.
3. **Designer-friendly.** Everything is configured with HTML attributes in the Webflow Designer. Names should be close to Finsweet's so migration is mechanical.
4. **Small and testable.** TypeScript, zero runtime dependencies (or one small search lib), unit and e2e tests.

### Non-goals (for now)
- No server and no Webflow Data API calls from the browser. **Never put a Webflow API token in front-end code.**
- No reimplementation of every Finsweet solution. Only List Load, Filter, Sort, plus pagination/load-more and URL state.
- No virtual scrolling until we have more than ~2,000 items.

---

## 2. Tech stack and repo layout

- TypeScript (strict), Vite in library mode → single ES module + IIFE bundle (`wfl.js`, `wfl.min.js`), target `es2019`.
- Tests: Vitest + happy-dom for units; Playwright for e2e against local HTML fixtures and the Webflow staging URL.
- Lint/format: ESLint + Prettier.
- Bundle-size budget: **< 15 KB min+gzip** for core.
- Distribution: see `hosting-and-release.md`.

```
/src
  index.ts              # auto-init entry, exposes window.wfl
  orchestrator.ts       # fixed init pipeline per instance
  config.ts             # reads attributes → typed config
  data/
    source.ts           # DataSource interface
    feedSource.ts       # feed-page loader (default)
    jsonSource.ts       # future: fetch JSON endpoint (Webflow Cloud)
    parse.ts            # feed HTML → Item[]
    cache.ts            # localStorage/IndexedDB cache keyed by publish date
    concurrency.ts      # pMap with limit
  engine/
    index.ts            # facet indexes: field → value → Set<id>
    filter.ts           # apply filter state → id list
    sort.ts
    search.ts           # normalised text search
    facets.ts           # counts per option given current state
  state/
    store.ts            # tiny observable store
    url.ts              # state ↔ URL query sync
  ui/
    controls.ts         # bind checkboxes, radios, selects, ranges, search, clear
    render.ts           # template cloning + keyed DOM diff
    pagination.ts       # pages / load more / infinite
    states.ts           # empty, loading, results count, active tags
  webflow/
    reinit.ts           # IX2 / tabs / sliders / lightbox re-init
    publishDate.ts      # read "Last Published" comment
  utils/
/tests
  unit/
  e2e/
  fixtures/             # static HTML copies of Webflow pages and feed pages
/docs
  planning/             # specs from the planning side (read-only for Claude Code)
  PROGRESS.md           # status log kept by Claude Code
  attributes.md         # designer-facing reference
  setup-guide.md        # step-by-step Webflow setup for designers
  migration-from-finsweet.md
```

---

## 3. Data source: the feed page

### 3.1 How it is set up in Webflow (document this in `docs/attributes.md`)
- A page, e.g. `/feeds/products`. No styles, no images, no navbar. Set to `noindex` and excluded from the sitemap.
- **Exactly one** Collection List, 100 items per page, **pagination on**, **Show page count on**.
- Each Collection Item is an empty `div` with custom attributes bound to CMS fields:

```html
<div wfl-item
     data-id="{{slug}}"
     data-slug="{{slug}}"
     data-name="{{name}}"
     data-category="{{category slug}}"
     data-tags="{{multi-ref as comma list — see 3.4}}"
     data-price="{{price}}"
     data-date="{{date ISO}}"
     data-url="/products/{{slug}}"
     data-image="{{main image url}}"></div>
```

- **Item key (approved):** bind `data-id` to the item **slug** everywhere (feed items and the real page's Collection Items). Slugs are stable and always bindable in Webflow custom attributes.
- Field names are free-form: every `data-*` attribute becomes a property on the item (`data-price` → `item.price`).
- Optional type hints on the list wrapper: `wfl-types="price:number,date:date,tags:list,featured:boolean"`. Supported types: `text` (default), `number`, `date`, `list`, `boolean` (approved; `true`/`1`/`yes`/`on` → true).
- **Field formats in the feed (approved):** dates bound with an ISO-like format (`YYYY-MM-DD`, or the closest Webflow date format that `Date.parse` reads reliably in Safari too); numbers raw, without thousands separators or currency symbols. The parser may warn in debug mode when a `date` or `number` field fails to parse.

### 3.2 Loader algorithm (`feedSource.ts`)
1. `fetch(feedUrl)` → text → `DOMParser` → `Document`.
2. Parse items from page 1 (`[wfl-item]`).
3. Find the "Next" link: `.w-pagination-next`. If it is missing → done (single page).
4. Read the pagination query parameter name from the Next link's URL: the key ending in `_page` (Webflow generates it, e.g. `a1b2c3_page`). **Never hardcode it.**
5. Read the total page count from `.w-page-count` (text like `1 / 5`). Parse defensively (trim, split on `/`).
6. If the total is known → fetch pages `2..N` in parallel with concurrency **5** (`pMap`).
7. If the page count is missing or unparsable → **fallback:** follow Next links sequentially until there are none.
8. De-duplicate by `id`, preserve feed order (this is the CMS default sort).
9. Timeouts: 10 s per request, 1 retry with backoff. On total failure, keep the server-rendered first page working (see §6.1) and log a warning.

```ts
export interface Item { id: string; [field: string]: unknown }
export interface DataSource { load(signal?: AbortSignal): Promise<Item[]> }
```

### 3.3 Cache (`cache.ts`)
- Key: `wfl:v1:<feedUrl>:<publishDate>`.
- `publishDate` comes from the `<!-- Last Published: ... -->` comment in the **current page's** HTML (`document.documentElement` previous siblings / `document.childNodes`). If missing, fall back to a 10-minute TTL.
- Strategy: **stale-while-revalidate.**
  - **Fresh** = same publish date **and** the entry is younger than `maxAge` (default 10 minutes, configurable with `wfl-cache-max-age="<minutes>"`) → use it, no fetch.
  - **Stale** = same publish date but older than `maxAge`, or an older publish date → render from it immediately, fetch fresh data in the background, re-render only if the items changed, replace the entry, delete old keys.
  - **Miss** → fetch, render, store.
  - Reason (approved): single CMS items can be published from the CMS panel without a full site publish, and it is not guaranteed that the listing page's `Last Published` comment changes. The age limit bounds staleness to `maxAge`. Do not rely on "the whole site is published at once"; update that comment in `publishDate.ts`.
- Storage: `localStorage` when the payload is < 2 MB, otherwise IndexedDB. Wrap all storage access in try/catch (Safari private mode, quota).
- `wfl-cache="false"` on the list disables caching (useful for debugging).

### 3.4 Multi-reference fields
- Preferred: a nested Collection List inside the feed item that outputs `<span wfl-ref="tags" data-value="{{slug}}"></span>`. The parser collects them into an array.
- Nested lists have size limits in Webflow. If a relation can exceed that, use a **second feed** (e.g. `/feeds/product-tags`) and join by id in JS. `wfl-join` is **deferred** (not needed at ~100 items). When it is built, use the proposal from `PROGRESS.md`: join items carry `data-<foreignKey>` and `data-value`; the parent field collects `value`, falling back to the join item's `id`.

### 3.5 Future adapter
`jsonSource.ts` fetches `GET /app/api/items` (Webflow Cloud) returning `Item[]`. Selected with `wfl-source="json:/app/api/items"`. Only the data layer changes.

---

## 4. Attribute API (designer-facing)

Keep this table in `docs/attributes.md`. Finsweet equivalents are listed to help migration.

### 4.1 List instance
| Attribute | Placed on | Purpose | Finsweet equivalent |
|---|---|---|---|
| `wfl-list="<instance>"` | Collection List wrapper on the real page | Declares an instance | `fs-list-element="list"` |
| `wfl-feed="/feeds/products"` | same | Feed page URL | — |
| `wfl-template` | first Collection Item (or a hidden item) | Card template to clone | — |
| `wfl-key="id"` | list | Field used as the item key (default `id`) | — |
| `wfl-mode="pages \| more \| infinite \| all"` | list | Display mode | `fs-list-load` |
| `wfl-page-size="12"` | list | Items per page/batch | — |
| `wfl-sort="date:desc"` | list | Default sort | — |
| `wfl-url="true"` | list | Sync state to URL (default true) | `fs-list-showquery` |
| `wfl-cache="false"` | list | Disable cache | — |

### 4.2 Binding fields into the card template
- `wfl-field="name"` → sets `textContent`.
- `wfl-field-src="image"` → sets `src` (and removes `srcset`/`sizes` to avoid stale Webflow responsive images).
- `wfl-field-href="url"` → sets `href`.
- `wfl-field-attr="data-x:fieldName"` → any attribute.
- `wfl-field-bg="image"` → background-image.
- `wfl-show-if="featured"` → hides the element when the field is falsy.
- Rich text / HTML is **not** injected by default (XSS). Opt-in `wfl-field-html="body"` only for trusted CMS fields.

### 4.3 Filters
All filter controls live inside `wfl-filters="<instance>"` (a form or div; prevent form submit).

| Attribute | Placed on | Notes |
|---|---|---|
| `wfl-filter="category"` | checkbox / radio / select / input | Field to filter by. Value from the control's `value`, or `wfl-value="x"` |
| `wfl-match="any \| all"` | group wrapper or control | OR vs AND **within** a field (default `any`). Fields are combined with AND |
| `wfl-op="eq \| contains \| gte \| lte \| range"` | control | Default `eq`; `contains` for text and list fields |
| `wfl-type="number \| date \| text \| list"` | control | Overrides type inference |
| `wfl-search="name,description"` | text input | Full-text search across the listed fields; debounce 200 ms |
| `wfl-range="price"` + `wfl-range-min` / `wfl-range-max` | two number inputs | Inclusive range |
| `wfl-clear` / `wfl-clear="category"` | button | Clear all / clear one field |
| `wfl-facet-count` | span inside a filter option | Number of results if this option were toggled |
| `wfl-hide-empty` | option wrapper | Hide (or `wfl-disable-empty` to disable) options with 0 results |
| `wfl-active-tags` + child `wfl-tag-template` | wrapper | Chips of active filters; clicking removes one |
| `wfl-sort-control` | select or buttons with `wfl-sort-value="price:asc"` | User sorting |

**Filter value precedence (approved):** `wfl-value` → the control's `value` (unless it is the browser default `"on"`) → the label text.

**Webflow checkbox quirk:** custom checkboxes wrap the real `input` and toggle `.w--redirected-checked` on a sibling div. Bind to the `input`, and keep the visual class in sync when state is set programmatically (URL restore, clear).

### 4.4 Output elements
| Attribute | Purpose |
|---|---|
| `wfl-count="results"` / `wfl-count="total"` | "Showing X of Y" |
| `wfl-empty` | Shown when there are no results |
| `wfl-loading` | Shown while data loads (hidden after first render) |
| `wfl-more` | Load-more button (mode `more`) |
| `wfl-pagination` + `wfl-page-prev` / `wfl-page-next` / `wfl-page-numbers` | Numbered pages (mode `pages`) |
| `wfl-sentinel` | Optional explicit sentinel for `infinite` |

---

## 5. Engine

- **Normalisation:** lower-case, trim, strip diacritics (`normalize('NFD')`), treat comma-separated `list` fields as arrays.
- **Indexes:** on load build `Map<field, Map<normalisedValue, Set<id>>>` for every field used by a filter.
- **Filter:** for each active field, union the sets of its selected values (`any`) or intersect them (`all`). Intersect across fields. Ranges and search run as predicates on the remaining candidates.
- **Facet counts:** for each option, the count of results if the state for *its own field* is replaced/extended by that option, while the other fields keep their current state (standard faceted-search behaviour).
- **Sort:** stable sort; numbers and dates by value; strings with `Intl.Collator`.
- **Performance target:** < 5 ms per filter change at 2,000 items on a mid-range phone. Move to a Web Worker only if measured above 16 ms.

Pure functions, no DOM — the engine must be fully unit-testable.

---

## 6. Rendering and Webflow integration

### 6.1 Progressive enhancement
- The real page keeps a native Collection List showing the first N items (SEO + instant paint).
- On init, the library takes the first item as the template (`wfl-template`, or the first `.w-dyn-item`), then reconciles: items already in the DOM with matching `data-id` are reused, not re-created.
- **Add a `data-id` custom attribute to the real page's Collection Item too**, so server-rendered and JS-rendered cards can be matched.
- If loading fails, the native list stays usable.

### 6.2 Render
- Keyed reconciliation: keep a `Map<id, Element>`; only add/remove/reorder what changed. No `innerHTML` rebuild of the whole list.
- Images: set `loading="lazy"`, `decoding="async"`.
- Hide native Webflow pagination inside an enhanced list.
- Batch DOM writes in `requestAnimationFrame`.

### 6.3 Re-init after render (`webflow/reinit.ts`)
- `window.Webflow?.require?.('ix2')?.init()` — debounced, called once per render, only if IX2 is present.
- Optional hooks for tabs/sliders/lightbox: `Webflow.require('slider').redraw()`, `Webflow.require('lightbox').ready()`, guarded.
- Emit events so custom code can hook in (see §8).

### 6.4 Init order (orchestrator) — must be deterministic
```
DOMContentLoaded
 → read config for every [wfl-list]
 → bind controls (disabled + aria-busy until data is ready)
 → read URL state
 → data: cache hit? use it : load feed
 → build indexes
 → apply state → render → update counts/facets/tags/empty
 → enable controls, hide wfl-loading
 → webflow reinit
 → emit "wfl:ready"
 → background revalidation (if stale cache) → re-render if data changed
```
Each instance runs its own pipeline. Instances on the same page that share one `wfl-feed` share one fetch (in-memory promise cache). No `setTimeout` guessing anywhere.

---

## 7. URL state
- Format: `?category=shoes,bags&price=10-200&q=red&sort=price:asc&page=2`. Use the instance name as a prefix when there is more than one instance on the page: `?products.category=...`.
- `history.replaceState` while typing in search; `pushState` for discrete changes, so the Back button walks filter history.
- Restore state on load **before** the first render (no flash of unfiltered results).
- Handle `popstate`.

---

## 8. Public JS API

```ts
window.wfl = {
  instances: Map<string, Instance>,
  get(name: string): Instance | undefined,
  init(root?: Element): Promise<void>,   // for manually injected markup
  version: string,
}

interface Instance {
  items: Item[]
  results: Item[]
  state: FilterState
  setFilter(field: string, values: string[]): void
  clear(field?: string): void
  setSort(spec: string): void
  goTo(page: number): void
  refresh(): Promise<void>               // refetch feed, bypass cache
  on(event: 'ready' | 'change' | 'render' | 'error', cb: (e) => void): () => void
}
```
DOM events are also dispatched on the list element: `wfl:ready`, `wfl:change`, `wfl:render`, `wfl:error`.

Debug: `?wfl-debug=1` or `localStorage.wflDebug = 1` logs timings (load, parse, index, render) and config warnings, e.g. "filter field `catgory` not found in items".

---

## 9. Accessibility
- Results count is in an `aria-live="polite"` region.
- Controls are disabled with `aria-busy="true"` until data is ready.
- After a page change, move focus to the list heading or the first result.
- Load-more and pagination are real `<button>`/`<a>` elements, reachable with the keyboard.

---

## 10. Testing

### Unit (Vitest)
- `parse.ts`: data attributes → items, type coercion, list fields, multi-ref spans.
- Pagination discovery: param name detection, page-count parsing (`"1 / 5"`, `"1/5"`, missing), fallback path.
- Engine: any/all, cross-field AND, ranges, search with diacritics, facet counts, sorting stability.
- Cache: hit, stale revalidate, publish-date change, storage throwing.
- URL: round-trip state ↔ query, multi-instance prefixes.

### E2E (Playwright)
- Fixtures: static copies of a real feed page (pages 1–3) and a listing page, served locally. Route-intercept the feed URLs.
- Scenarios: load → filter → URL updates → reload restores state → Back button; clear all; empty state; load-more; cache hit on second visit; feed failure keeps native list.
- A smoke suite against the Webflow staging domain (`*.webflow.io`), run manually before a release.

### Performance check
- Script with 2,000 generated items: measure load (mocked network), index build and filter latency. Fail CI if a filter change exceeds 16 ms in Node.

---

## 11. Build order (milestones)

1. **Scaffold:** Vite lib config, TS strict, Vitest, Playwright, ESLint, CI (GitHub Actions: lint, test, build, size check).
2. **Data layer:** `parse`, `feedSource` (+ fallback), `concurrency`, `cache`, `publishDate`. Unit tests with fixtures.
3. **Engine:** indexes, filter, search, sort, facets. Unit tests.
4. **Config + controls:** read attributes, bind inputs (incl. the Webflow checkbox quirk), store.
5. **Render:** template, keyed reconcile, counts, empty, loading, active tags.
6. **Pagination modes:** `all`, `more`, `pages`, `infinite`.
7. **URL state** + `popstate`.
8. **Webflow re-init**, events, public API, debug mode.
9. **Docs:** `docs/attributes.md`, `docs/setup-guide.md` (step-by-step for designers, see `webflow-setup-and-seo.md`), `docs/migration-from-finsweet.md`, example HTML in `/examples`.
10. **E2E** on staging, then migrate the first production page.

After each milestone: run the tests, update the docs, keep the bundle under budget.

---

## 12. Coding rules
- No global state outside `window.wfl`. Everything is per instance.
- Never throw past the public boundary: catch, emit `wfl:error`, keep the native list working.
- Never use `innerHTML` with CMS data (except the explicit `wfl-field-html` opt-in).
- No polling, no arbitrary `setTimeout` delays to "wait for Webflow".
- Prefer small pure functions; keep DOM access in `ui/` and `webflow/`.
- Every attribute the code reads must appear in `docs/attributes.md`.

## 13. Embedding in Webflow
See `hosting-and-release.md` (loader snippet, versions, dev mode). Do not load Finsweet list scripts on the same page as `wfl`.

## 14. Open questions to confirm with the team
- Which collections and pages are in the first migration?
- Exact list of fields per collection and which are filterable.
- Is Webflow Localization used? If yes, a feed page per locale (`/es/feeds/products`) is needed, and the cache key must include the locale.
- Which interactions/components inside cards need re-init (IX2, sliders, lightbox)?
