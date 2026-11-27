# Progress

Maintained by Claude Code. See `CLAUDE.md` → "How we sync".

## Milestones

| #   | Milestone                                                               | Status      | Notes                                                                   |
| --- | ----------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| 1   | Scaffold (Vite, TS, Vitest, Playwright, ESLint, CI, English-only check) | Done        | 2026-11-28. All checks pass locally. Not committed yet; CI not yet run. |
| 2   | Data layer (parse, feed source, concurrency, cache, publish date)       | Not started |                                                                         |
| 3   | Engine (indexes, filter, search, sort, facets)                          | Not started |                                                                         |
| 4   | Config + controls                                                       | Not started |                                                                         |
| 5   | Render (template, keyed reconcile, counts, empty, loading, tags)        | Not started |                                                                         |
| 6   | Pagination modes (all, more, pages, infinite)                           | Not started |                                                                         |
| 7   | URL state                                                               | Not started |                                                                         |
| 8   | Webflow re-init, events, public API, debug mode                         | Not started |                                                                         |
| 9   | Docs (attributes, setup guide, migration, examples)                     | Not started |                                                                         |
| 10  | E2E on staging, first production page                                   | Not started | Release workflow (`release.yml`) is planned for this milestone.         |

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

## Decisions

- **Three bundles instead of two.** The loader snippet loads `wfl.js` (dev) and `wfl.min.js`
  (prod) as classic scripts, so both must be IIFE. The ES module ships as `wfl.esm.js`.
- **No global besides `window.wfl`.** The IIFE entry (`src/index.ts`) has no exports, so Vite does
  not create a named global (`var wflBundle = ...`).
- **Zero runtime dependencies.** No search library; normalised search will live in
  `engine/search.ts`.
- **The size budget applies to the whole `wfl.min.js`.**
- **Git hooks without Husky.** `core.hooksPath` keeps the dependency list shorter.
- **Filter value precedence (for milestone 4):** `wfl-value` → control `value` (unless it is the
  browser default `"on"`) → label text. This reconciles the two planning files.
- **Recommended `data-id` binding:** the item slug (stable, always bindable in Webflow).
- **License:** MIT (the repo must be public for jsDelivr).

## Deviations from the spec

- **`dist/` is in `.gitignore`.** `hosting-and-release.md` says not to gitignore it. Ignoring it
  keeps local builds from dirtying the tree and prevents accidental commits. The release workflow
  will run `git add -f dist` on a release commit that the tag points to; that commit does not
  land on `main`. jsDelivr still serves `dist/` at the tag.
- **Bundle file names:** `wfl.js`, `wfl.min.js` (both IIFE) plus `wfl.esm.js` (see Decisions).

## Questions for planning

1. Please confirm the `dist/` handling above (gitignored on `main`, force-added in release commits).
2. Please confirm the filter value precedence (`wfl-value` → `value` unless `"on"` → label text).
3. Can Webflow's "Item ID" be bound in custom attributes? If not, the docs will use the slug for
   `data-id` everywhere.
4. Confirm MIT as the license.

## Next to test on Webflow

- Nothing on Webflow yet (milestone 1 is tooling only).
- Dev mode on this machine: another project's Vite server already listens on `[::1]:5173`, so
  `http://localhost:5173` may reach that server instead of `wfl`. Stop it, or run
  `npm run dev:serve -- --port 5180` and use that port in `localStorage.wflDev`.
