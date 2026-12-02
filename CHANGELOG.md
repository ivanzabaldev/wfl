# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-02

### Added

- Several collections in one list: `wfl-feed` accepts several feed URLs separated by commas, and
  several Collection Lists inside one `wfl-list` are merged, each with its own card design. Ids that
  repeat across collections get a suffix (`intro~2`).

## [0.1.0] - 2026-12-01

First test version. Not yet tested on a real Webflow site.

### Added

- Project scaffold: TypeScript (strict), Vite library build (`wfl.js`, `wfl.min.js`, `wfl.esm.js`),
  Vitest + happy-dom, Playwright, ESLint, Prettier, GitHub Actions CI.
- `window.wfl` public API: `instances`, `get`, `init`, `version`, and list instances with events.
- `npm run check:english` (English-only check) and a pre-commit hook.
- `npm run size` bundle-size budget check (25 KB min+gzip).
- `npm run dev:serve` local dev server for testing builds on the Webflow staging site.
- Data layer: feed-page parser with `wfl-types` and `wfl-ref`, Webflow pagination discovery,
  parallel loading with a sequential fallback, timeout and retry, and a localStorage / IndexedDB
  cache with stale-while-revalidate (`wfl-cache-max-age`, 10 minutes by default). The cache holds
  raw values, and lists that load at the same time share requests. Numbers are parsed strictly.
- Engine: filters (`eq`, `contains`, `gte`, `lte`, `range`; any/all), ranges, search, sorting by
  several fields, and facet counts. `npm run perf` checks its speed.
- Controls: inputs, labels, groups, or any element as a button; generated options, sliders, and
  several copies of a control kept in sync.
- Cards: text templates, formats, conditions, repeated values, CSS variables, classes, static
  tiles, and external templates. Lists without a feed use the cards on the page.
- Display modes `all`, `more`, `infinite` and `pages`; counters, status elements and filter tags.
- URL state with Back button support, Webflow re-initialisation, and debug mode.
- Designer docs, example pages, a release workflow, and staging smoke tests
  (`npm run test:staging`).
