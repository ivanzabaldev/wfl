# Progress

Maintained by Claude Code. See `CLAUDE.md` → "How we sync".

## Milestones

| #   | Milestone                                | Status      | Notes                                                                                                                                    |
| --- | ---------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Scaffold                                 | Done        | Committed in `3326e4c` and pushed to `main`.                                                                                             |
| 2   | Data layer                               | Done        | Committed in `92a2109` and pushed. Later changes (cache `maxAge`, parse warnings, raw items) were committed on 2026-12-01.               |
| 3   | Engine                                   | Done        | Committed on 2026-12-01, like everything below.                                                                                          |
| 4   | Config + controls                        | Done        |                                                                                                                                          |
| 5   | Render                                   | Done        |                                                                                                                                          |
| 6   | Pagination modes                         | Done        |                                                                                                                                          |
| 7   | URL state                                | Done        |                                                                                                                                          |
| 8   | Webflow re-init, events, API, debug mode | Done        | Webflow modules are only tested with stand-ins, not with the real webflow.js.                                                            |
| 9   | Docs and examples                        | Done        |                                                                                                                                          |
| 10  | E2E on staging, first production page    | **Blocked** | The release workflow and the staging smoke tests are written. Still to do: run them on a real site, release, and migrate the first page. |

Bundle size: 20.34 KB min+gzip (budget 25 KB). Nothing has been tested on a real Webflow site yet.

### Milestone 1: what exists

- **Toolchain:** TypeScript 6 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`),
  Vite 8 library build, Vitest 5 + happy-dom, Playwright (Chromium), ESLint 10 flat config with
  `typescript-eslint` strict, Prettier. Node 24 in CI (`.nvmrc`), Node >= 22 supported.
- **Build** (`scripts/build.mjs`, three Vite passes):
  - `dist/wfl.js`: IIFE, unminified (dev mode)
  - `dist/wfl.min.js`: IIFE, minified (production)
  - `dist/wfl.esm.js`: ES module
- **Source:** `src/api.ts` (the `window.wfl` object: `instances`, `get`, `init`, `version`);
  `src/index.ts` (auto-init entry, no exports); `src/esm.ts` (ESM entry, re-exports the API).
- **Checks:** `check:english` (Cyrillic U+0400-U+04FF in any tracked or untracked, non-ignored
  text file; `--staged` mode for the hook), `size` (gzip of `wfl.min.js`), and an ESLint rule that
  bans `innerHTML`/`outerHTML` in `src/`.
- **Pre-commit hook:** `.githooks/pre-commit` (check-english on staged files + ESLint on staged
  JS/TS). Installed by `npm install` via `prepare`, which runs `git config core.hooksPath .githooks`.
- **CI:** `.github/workflows/ci.yml`: check:english → lint → format:check → typecheck → unit →
  build → size → Playwright e2e. `npm run ci` runs the same sequence locally.
- **Dev mode:** `npm run dev:serve` (watch build + static server, port 5173 by default,
  `-- --port <n>` to change). Sends CORS and `Access-Control-Allow-Private-Network` headers.
- **Other:** `README.md`, `CHANGELOG.md`, `LICENSE` (MIT), `examples/loader.html`.

### Milestone 2: what exists

- `src/data/source.ts`: `Item`, `DataSource`, `FieldType`, `parseTypeHints()` (`wfl-types`).
- `src/data/parse.ts`: `[wfl-item]` → `Item[]`. Every `data-*` attribute becomes a camelCase field;
  `wfl-types` coerces values; `wfl-ref` spans (nested lists) become arrays and merge with list
  values; items without a key are skipped; `dedupeById()` keeps the first occurrence. The
  `onWarning` hook (also accepted by `createFeedSource()`) receives `{ itemId, field, type, value }`
  for every non-empty `number` or `date` value that fails to parse.
- `src/data/pagination.ts`: `findPageParam()` (the generated `*_page` key, never hardcoded),
  `parsePageCount()` (`"1 / 5"`, `"1/5"`, invalid → `null`), `buildPageUrl()`, `readPagination()`.
- `src/data/fetch.ts`: `fetchText()` with a 10 s per-attempt timeout, 1 retry with exponential
  backoff (500 ms), caller `AbortSignal`, and `FeedError` (`http` / `network` / `timeout` /
  `abort`). 4xx responses other than 408/429 are not retried.
- `src/data/concurrency.ts`: `pMap()` with a limit, order-preserving, fail-fast.
- `src/data/feedSource.ts`: `createFeedSource()` implements spec §3.2: page 1, then pages 2..N
  in parallel (concurrency 5) when the page count is known; otherwise follows Next links
  sequentially with loop protection; de-duplicates by id; keeps feed order.
- `src/data/cache.ts`:
  - `createFeedCache()`: key `wfl:v1:<feedUrl>:<publishDate>`, or `...:ttl` when the publish date
    is unknown. An entry is fresh only when its key matches and it is younger than `maxAge`
    (default 10 minutes). localStorage below 2 MB, IndexedDB above; every storage call is guarded;
    writing removes the feed's other entries.
  - `loadWithCache()`: fresh hit → no fetch; stale hit → items plus a `revalidate()` callback that
    resolves to `{ items, changed }`; miss → fetch + store.
  - `parseMaxAge()`: parses `wfl-cache-max-age` (minutes). Reading the attribute from the list
    element is part of milestone 4 (config).
- `src/webflow/publishDate.ts`: `readPublishDate()` reads the `Last Published` comment; Webflow's
  date format becomes ISO, any other text is used as-is.
- Since milestone 3: sources and the cache hold **raw** items. `toItems()` applies `wfl-key` and
  `wfl-types` per list. `src/data/feedStore.ts` shares running requests between lists.

### Milestones 3-8: what exists

- `src/engine/`: pure functions, no DOM. Indexes, filters (`eq`, `contains`, `gte`, `lte`,
  `range`; any/all), inclusive ranges, search, multi-key sort, type inference, facet counts in one
  pass. Facet counts are compared with a brute-force version on generated data.
- `src/config.ts`, `src/scope.ts`: list settings, and which list an element belongs to.
- `src/ui/controls.ts`: native inputs, labels or groups around them, and any element as a button.
  Keeps copies of a control in sync, handles Webflow's checkbox class, and stops form submission.
- `src/ui/render.ts`, `bind.ts`: finds the cards and the template, updates the DOM by key, and
  fills in cards.
- `src/ui/facets.ts`, `states.ts`, `pagination.ts`: facet counts, generated options, counters,
  status elements, tags, and the four display modes.
- `src/state/`: store and URL state. `src/orchestrator.ts`: the pipeline for one list.
  `src/api.ts`: `window.wfl`.
- `src/webflow/reinit.ts`: restarts Webflow modules, at most once per frame.
- `src/utils/debug.ts`: debug mode.

### Milestones 9-10: what exists

- `docs/attributes.md`, `docs/setup-guide.md`, `docs/migration-from-finsweet.md`,
  `examples/feed-page.html`, `examples/listing-page.html`. A unit test fails if an attribute used
  in `src/` is missing from `attributes.md`. An e2e test runs the example pages as they are.
- `.github/workflows/release.yml` (run by hand) and `scripts/release-notes.mjs`. **The workflow has
  never been run.** It checks the version, changelog and tag, runs `npm run ci`, and pushes only
  the tag, which points to a commit with `dist/`.
- `npm run test:staging`: smoke tests for a real page (desktop and mobile sizes). Tried only on a
  local fixture.

### Test results (2026-11-30, local)

- 252 unit tests and 9 e2e tests (Chromium only) pass. The e2e layouts are a grid with a feed, a
  table without a feed, a strip and an infinite list sharing one feed, and the example pages.
- `npm run perf`, 2,000 items on the development machine: a filter change with sorting and 50
  facet counts takes about 0.2 ms (median; limit 16 ms), or about 8 ms the first time. Not measured
  on a phone, so the 5 ms target is unconfirmed. Feed loading time is not measured.
- Not tested: Safari, Firefox, screen readers, the real webflow.js, real feed pages.

## Decisions

- **Three bundles instead of two.** The loader snippet loads `wfl.js` (dev) and `wfl.min.js`
  (prod) as classic scripts, so both must be IIFE. The ES module ships as `wfl.esm.js`.
- **No global besides `window.wfl`.** The IIFE entry (`src/index.ts`) has no exports, so Vite does
  not create a named global (`var wflBundle = ...`).
- **Zero runtime dependencies.** No search library; normalised search will live in
  `engine/search.ts`.
- **The size budget applies to the whole `wfl.min.js`, and is 25 KB** (raised from 15 KB by the
  project owner on 2026-12-01). The additions that make the library work with any layout are worth
  more than the few KB they add, and 25 KB leaves room for fixes. The check still catches growth.
- **Git hooks without Husky.** `core.hooksPath` keeps the dependency list shorter.
- **Repository renamed** from `filters` to `wfl` (2026-11-28). Remote, `package.json`, README and
  `examples/loader.html` use `https://github.com/ivanzabaldev/wfl`.
- **`dist/` handling (approved by planning):** `dist/` stays in `.gitignore` on `main`; the release
  workflow force-adds it (`git add -f dist`) in a release commit that only the tag points to.
  See `hosting-and-release.md` §1 and §4.
- **Filter value precedence (approved by planning):** `wfl-value` → control `value` (unless it is
  the browser default `"on"`) → label text. See `library-spec.md` §4.3.
- **Item key (approved by planning):** `data-id` is bound to the item slug everywhere (feed items
  and the real page's Collection Items). See `library-spec.md` §3.1.
- **License (approved by planning):** MIT.
- **Dates are stored as Unix timestamps (ms)** so sorting and ranges compare numbers. Invalid or
  empty dates are omitted from the item.
- **Field type `boolean` (approved by planning)** (`"true"`, `"1"`, `"yes"`, `"on"` → `true`). Webflow switch fields
  render `"true"`/`"false"`, and the string `"false"` would otherwise be truthy for `wfl-show-if`.
  See `library-spec.md` §3.1.
- **Cache freshness (approved by planning):** fresh = same publish date and younger than `maxAge`
  (`wfl-cache-max-age`, default 10 minutes). See `library-spec.md` §3.3. Implementation choices:
  - `maxAge` also replaces the separate TTL used when the publish date is unknown.
  - `0` means "always revalidate". Empty, negative or invalid values give the default.
  - An entry saved in the future (the clock moved back) is stale.
  - Revalidation always replaces the entry, even with equal items, which renews its age. A failed
    revalidation leaves the old entry in place.
- **Numbers are parsed strictly** (`library-spec.md` §3.1: raw numbers). The parser used to strip
  commas and spaces, which silently turned `49,90` into `4990`. Such values are now omitted and
  reported through `onWarning`.
- **Parse warnings have a limit.** `Date.parse` is lenient in some
  browsers, so a malformed date that the browser still accepts gives no warning.
- **Untyped fields stay strings** in the parser. Type inference (spec §4.3 `wfl-type`) belongs to
  the engine (milestone 3).
- **The key field becomes `item.id`.** With `wfl-key="slug"`, `item.id` is the slug and a
  `data-id` attribute, if present, is ignored.
- **One failed feed page fails the whole load** (after its retry). Partial data would give wrong
  filters and counts; the caller keeps the native list and emits `wfl:error`.
- **The cache holds raw items** (`library-spec.md` §3.3). Types and keys are applied per list, so
  lists with different `wfl-types` or `wfl-key` can share a feed without changing the cache key.
  Parse warnings now also work for cached items, so debug mode does not need to skip the cache.
- **Feeds are requested with `cache: 'no-cache'`**, so the browser's HTTP cache cannot return an old
  copy without checking with the server. Webflow's CDN can still return one. Please confirm.
- **Facet counts:** for `any` filters, the items that have the option, ignoring the filter's own
  selection. For `all` filters, the results left after adding the option. This is how §4.3
  ("toggled") and §5 ("replaced/extended") were read. Approved with the milestone 3 plan.
- **`wfl-op` is always `eq` by default.** Approved with the milestone 3 plan.
- **No layout assumptions** (requested on 2026-11-30: it must suit any project, design and layout).
  Additions to the spec:
  - Structure: `wfl-for`, `wfl-items`, `wfl-static`, `<template>` or external templates, several
    copies of a control, and any element as a button.
  - Lists without `wfl-feed`: the cards on the page are the items.
  - Cards: `{field}` templates, `wfl-format`, `wfl-each`, `wfl-field-style`, `wfl-field-class`, and
    conditions with `!`, `=`, `!=`, `|`.
  - Lists: `wfl-where`, `wfl-locale`, `wfl-reinit`, `wfl-scroll`, `wfl-infinite-margin`, sorting
    by several fields.
  - Filters: `wfl-options`, `wfl-single`, `wfl-default`, `wfl-selected`, `wfl-range-auto`,
    `wfl-range-output`, `wfl-debounce`, `wfl-label`, custom active and disabled classes.
  - Output: `wfl-visible`, `wfl-error`, `wfl-display`, more `wfl-count` values, and `wfl-state`.
  - API: `setRange`, `setSearch`, `on('ready')` after the list is ready, and `destroy`.
- **`"true"` means "no value"** in attributes with an optional name (`wfl-clear="true"`), because
  Webflow users often type it.
- **Element ids in copied cards are kept.** Webflow places grid children with `#w-node-...` ids and
  repeats them in every Collection Item.
- **Webflow's checkbox class is set in the next frame,** after Webflow's own handler has toggled it.
- **Filtered links:** the items element is `visibility: hidden` until the first render (or an
  error), so the unfiltered cards do not flash. The layout does not move.
- **The first render is synchronous;** later ones use `requestAnimationFrame`. Otherwise a list
  opened in a background tab would not become ready.
- **Load more and infinite replace the history entry.** Page numbers add one.
- **Infinite mode watches the last card** instead of adding a sentinel, which could change the
  layout. `wfl-sentinel` still works.
- **Unsafe values are dropped:** `javascript:` and similar URLs, and bound `on*`, `srcdoc` and
  `style` attributes.
- **If the first load or render fails,** the cards and native pagination stay as they were.
  Controls stay disabled, and `refresh()` can recover.
- **Cache revalidation is split:** `loadWithCache()` returns a `revalidate()` callback; the
  orchestrator decides when to call it and whether to re-render (milestone 4+).
- **Shared requests** (spec §6.4) are handled by `feedStore.ts`, per `window.wfl`. Only requests
  that are still running are shared. After that, lists use the cache, so with `wfl-cache="false"`
  a list started later makes its own request.
- **`wfl-join` is deferred (approved by planning)**: not needed at ~100 items. When it is built,
  join items carry `data-<foreignKey>` (the parent id) and `data-value`; the parent field collects
  `value`, falling back to the join item's `id`. See `library-spec.md` §3.4.
- **Several collections in one list (owner request, 2026-12-02):** `wfl-feed` takes a
  comma-separated list of feeds, loaded in parallel and merged in order (`data/combine.ts`). One
  Collection List per feed inside `wfl-list` gives each collection its own card template; all
  cards are shown in the first list. Without a feed, several Collection Lists are merged the same
  way. Ids only need to be unique per collection: repeats get `~2`, `~3`... If any feed fails, the
  native lists stay as they are. This is not `wfl-join` (related data), which stays deferred, and
  each feed page still has exactly one Collection List.
- **Dev dependency `fake-indexeddb`** for IndexedDB tests (happy-dom has no IndexedDB).

## Deviations from the spec

- **Bundle size budget:** 25 KB instead of 15 KB (§2). See Decisions and question 1.
- **Bundle file names:** `library-spec.md` §2 lists `wfl.js` and `wfl.min.js` as "ES module +
  IIFE". We ship `wfl.js` and `wfl.min.js` (both IIFE, because the loader snippet loads them as
  classic scripts) plus `wfl.esm.js` (see Decisions).
- **`DataSource.load()` returns `RawItem[]`**, not `Item[]` (§3.2). See Decisions.
- **Controls:** `wfl-filter` can also go on a label or group (§4.3), because in Webflow the
  attribute often ends up on the label.
- **Filter keys:** `gte` and `lte` filters use `field:gte` and `field:lte` in the state and URL, so
  "from" and "to" controls can use the same field.
- **`jsonSource.ts`** (§3.5) is not built. It is listed as a future adapter.
- **The performance test does not measure loading** (§10), only the engine.

## Questions for planning

1. The project owner raised the size budget to 25 KB (see Decisions). Please update
   `library-spec.md` §2, which still says 15 KB.
2. Please send the real HTML source of 1-2 feed pages from staging (with pagination) and of one
   listing page with filters. All fixtures are synthetic.
3. Please confirm `cache: 'no-cache'` and the additions listed under "No layout assumptions".
4. Which page is migrated first, and what are its fields and filters?
5. Is Webflow Localization used? Each locale needs its own feed URL. The URL is part of the cache
   key, but `wfl` does not choose a feed by locale.
6. Which interactions, sliders or lightboxes do the cards use? IX2 and other Webflow modules are
   restarted on a best-effort basis. GSAP-based interactions are not (use the `wfl:render` event).
7. The Finsweet names in §4 differ from its current pages in places. For example, they list
   `fs-list-filtermatch` and `fs-list-fieldmatch`. See `docs/migration-from-finsweet.md`.

Resolved on 2026-11-28: `dist/` handling, filter value precedence, item key. Resolved on
2026-11-30: MIT license, `boolean` type, `wfl-join` (deferred), facet counts, default `wfl-op`, and
the cache key (raw items make a change unnecessary).

## Next to test on Webflow

Use a local build through dev mode (`README.md`). No release is needed.

1. **Feed page:** the Next link has class `w-pagination-next` and a `*_page` parameter,
   `.w-page-count` reads like `1 / N`, and all items load (`wfl.get('products').items.length`).
2. **Attributes:** check whether Webflow accepts empty values, and how dates, numbers, switches and
   image URLs are output.
3. **Cards:** compare new cards with Webflow's own cards. Check conditional visibility (including
   whether hidden elements are in the published HTML), images, nested lists and grid placement.
4. **Filters:** custom checkboxes and radios (click, reload, clear, Back). Make sure the form is
   never sent.
5. **Interactions:** with IX2, check that new cards animate, finished animations do not replay,
   and nothing stays invisible.
6. **Browsers:** Safari on iPhone and Mac, Firefox, and a real Android phone. Check speed too.
7. **SEO:** the feed has `noindex` and is not in the sitemap, and the list page's canonical link
   has no query string.
8. `WFL_STAGING_URL=<page> npm run test:staging`.

Dev mode on this machine: another project's Vite server already listens on `[::1]:5173`, so
`http://localhost:5173` may reach that server instead of `wfl`. Stop it, or run
`npm run dev:serve -- --port 5180` and use that port in `localStorage.wflDev`.
