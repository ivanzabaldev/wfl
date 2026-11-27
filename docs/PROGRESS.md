# Progress

Maintained by Claude Code. See `CLAUDE.md` → "How we sync".

## Milestones

| #   | Milestone                                                               | Status      | Notes                                                           |
| --- | ----------------------------------------------------------------------- | ----------- | --------------------------------------------------------------- |
| 1   | Scaffold (Vite, TS, Vitest, Playwright, ESLint, CI, English-only check) | Done        | 2026-11-28. Committed in `3326e4c` and pushed to `main`.        |
| 2   | Data layer (parse, feed source, concurrency, cache, publish date)       | Done        | 2026-11-28. Not committed yet. Not wired into `window.wfl` yet. |
| 3   | Engine (indexes, filter, search, sort, facets)                          | Not started |                                                                 |
| 4   | Config + controls                                                       | Not started |                                                                 |
| 5   | Render (template, keyed reconcile, counts, empty, loading, tags)        | Not started |                                                                 |
| 6   | Pagination modes (all, more, pages, infinite)                           | Not started |                                                                 |
| 7   | URL state                                                               | Not started |                                                                 |
| 8   | Webflow re-init, events, public API, debug mode                         | Not started |                                                                 |
| 9   | Docs (attributes, setup guide, migration, examples)                     | Not started |                                                                 |
| 10  | E2E on staging, first production page                                   | Not started | Release workflow (`release.yml`) is planned for this milestone. |

### Milestone 1: what exists

- **Toolchain:** TypeScript 6 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`),
  Vite 8 library build, Vitest 5 + happy-dom, Playwright (Chromium), ESLint 10 flat config with
  `typescript-eslint` strict, Prettier. Node 24 in CI (`.nvmrc`), Node >= 22 supported.
- **Build** (`scripts/build.mjs`, three Vite passes):
  - `dist/wfl.js`: IIFE, unminified (dev mode)
  - `dist/wfl.min.js`: IIFE, minified (production)
  - `dist/wfl.esm.js`: ES module
  - Current size: 0.16 KB min+gzip (budget 15 KB).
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
  values; items without a key are skipped; `dedupeById()` keeps the first occurrence.
- `src/data/pagination.ts`: `findPageParam()` (the generated `*_page` key, never hardcoded),
  `parsePageCount()` (`"1 / 5"`, `"1/5"`, invalid → `null`), `buildPageUrl()`, `readPagination()`.
- `src/data/fetch.ts`: `fetchText()` with a 10 s per-attempt timeout, 1 retry with exponential
  backoff (500 ms), caller `AbortSignal`, and `FeedError` (`http` / `network` / `timeout` /
  `abort`). 4xx responses other than 408/429 are not retried.
- `src/data/concurrency.ts`: `pMap()` with a limit, order-preserving, fail-fast.
- `src/data/feedSource.ts`: `createFeedSource()` implements spec §3.2: page 1, then pages 2..N
  in parallel (concurrency 5) when the page count is known; otherwise follows Next links
  sequentially with loop protection; de-duplicates by id; keeps feed order.
- `src/data/cache.ts`: `createFeedCache()` (key `wfl:v1:<feedUrl>:<publishDate>`, or `...:ttl`
  with a 10-minute TTL when the publish date is unknown; localStorage below 2 MB, IndexedDB above;
  every storage call guarded; writing removes the feed's other entries) and `loadWithCache()`
  (fresh hit → no fetch; stale hit → items plus a `revalidate()` callback; miss → fetch + store).
- `src/webflow/publishDate.ts`: `readPublishDate()` reads the `Last Published` comment; Webflow's
  date format becomes ISO, any other text is used as-is.
- Tests: 79 unit tests (parse, pagination, fetch with fake timers, pMap, feed source with
  synthetic Webflow fixtures in `tests/fixtures/feed/`, cache with `fake-indexeddb`, publish date).
- Size: the data layer is 3.43 KB min+gzip when bundled on its own with all exports kept.
  `wfl.min.js` does not include it yet (nothing imports it until the orchestrator, milestone 4+).

## Decisions

- **Three bundles instead of two.** The loader snippet loads `wfl.js` (dev) and `wfl.min.js`
  (prod) as classic scripts, so both must be IIFE. The ES module ships as `wfl.esm.js`.
- **No global besides `window.wfl`.** The IIFE entry (`src/index.ts`) has no exports, so Vite does
  not create a named global (`var wflBundle = ...`).
- **Zero runtime dependencies.** No search library; normalised search will live in
  `engine/search.ts`.
- **The size budget applies to the whole `wfl.min.js`.**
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
- **License:** MIT, pending confirmation (see Questions for planning).
- **Dates are stored as Unix timestamps (ms)** so sorting and ranges compare numbers. Invalid or
  empty dates are omitted from the item.
- **Extra field type `boolean`** (`"true"`, `"1"`, `"yes"`, `"on"` → `true`). Webflow switch fields
  render `"true"`/`"false"`, and the string `"false"` would otherwise be truthy for `wfl-show-if`.
  Listed in Questions for planning.
- **Untyped fields stay strings** in the parser. Type inference (spec §4.3 `wfl-type`) belongs to
  the engine (milestone 3).
- **The key field becomes `item.id`.** With `wfl-key="slug"`, `item.id` is the slug and a
  `data-id` attribute, if present, is ignored.
- **One failed feed page fails the whole load** (after its retry). Partial data would give wrong
  filters and counts; the caller keeps the native list and emits `wfl:error`.
- **Cache revalidation is split:** `loadWithCache()` returns a `revalidate()` callback; the
  orchestrator decides when to call it and whether to re-render (milestone 4+).
- **Shared in-memory fetch per feed URL** (spec §6.4) will live in the orchestrator, per
  `window.wfl` instance, not in the data layer.
- **`wfl-join` is deferred** until its semantics are confirmed (see Questions for planning).
- **Dev dependency `fake-indexeddb`** for IndexedDB tests (happy-dom has no IndexedDB).

## Deviations from the spec

- **Bundle file names:** `library-spec.md` §2 lists `wfl.js` and `wfl.min.js` as "ES module +
  IIFE". We ship `wfl.js` and `wfl.min.js` (both IIFE, because the loader snippet loads them as
  classic scripts) plus `wfl.esm.js` (see Decisions).

## Questions for planning

1. Confirm MIT as the license.
2. `wfl-join="tags:/feeds/product-tags:productId"` (spec §3.4): which value from the joined feed
   item goes into `item.tags`: its `id` (slug), or a specific field such as `data-value`? Proposal:
   join items carry `data-<foreignKey>` (the parent id) and `data-value`; `item.tags` collects
   `value`, falling back to the join item's `id`. Deferred until confirmed.
3. Confirm the extra `boolean` field type in `wfl-types` (see Decisions).
4. Please send the real HTML source of 1-2 feed pages from staging (with pagination). The current
   fixtures in `tests/fixtures/feed/` are synthetic, built from known Webflow markup.

Resolved: `dist/` handling, filter value precedence and the item key were answered in
`docs/planning/` on 2026-11-28 and moved to Decisions.

## Next to test on Webflow

- Nothing to test on Webflow yet: the data layer is not wired into `window.wfl`.
- When a staging feed page exists: check that the Next link has class `w-pagination-next`, its
  `href` contains a `*_page` parameter, and `.w-page-count` reads like `1 / N`.
- Dev mode on this machine: another project's Vite server already listens on `[::1]:5173`, so
  `http://localhost:5173` may reach that server instead of `wfl`. Stop it, or run
  `npm run dev:serve -- --port 5180` and use that port in `localStorage.wflDev`.
