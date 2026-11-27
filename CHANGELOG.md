# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Project scaffold: TypeScript (strict), Vite library build (`wfl.js`, `wfl.min.js`, `wfl.esm.js`),
  Vitest + happy-dom, Playwright, ESLint, Prettier, GitHub Actions CI.
- `window.wfl` public API skeleton (`instances`, `get`, `init`, `version`).
- `npm run check:english` (English-only check) and a pre-commit hook.
- `npm run size` bundle-size budget check (15 KB min+gzip).
- `npm run dev:serve` local dev server for testing builds on the Webflow staging site.
- Data layer (not wired into `window.wfl` yet): feed-page parser with `wfl-types` coercion and
  `wfl-ref` multi-reference values, Webflow pagination discovery, parallel feed loading with a
  sequential fallback, fetch with timeout and retry, publish-date reader, and a localStorage /
  IndexedDB cache with stale-while-revalidate.
