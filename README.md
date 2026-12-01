# wfl — Webflow List

A small, front-end-only library that loads, filters, sorts and paginates Webflow CMS Collection
Lists, configured entirely with `wfl-*` HTML attributes. It replaces Finsweet Attributes
(List Load / Filter / Sort).

> Status: feature-complete, but not released or tested on a real Webflow site yet. See [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Install on Webflow

Paste [`examples/loader.html`](examples/loader.html) into Site settings → Custom code → Footer.
It loads a pinned version from jsDelivr:

```
https://cdn.jsdelivr.net/gh/ivanzabaldev/wfl@<version>/dist/wfl.min.js
```

## Documentation

- [Setup guide](docs/setup-guide.md): step by step, for designers
- [Attribute reference](docs/attributes.md), including the JavaScript API
- [Moving from Finsweet](docs/migration-from-finsweet.md)
- Examples: [feed page](examples/feed-page.html), [listing page](examples/listing-page.html)

## Development

Requires Node 22+ (see `.nvmrc`).

```bash
npm install                        # also installs the pre-commit hook
npx playwright install chromium    # once, for e2e tests
```

| Script                                    | What it does                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `npm run build`                           | Builds `dist/wfl.js` (IIFE), `dist/wfl.min.js` (IIFE, minified), `dist/wfl.esm.js` (ESM) |
| `npm run dev:serve`                       | Watch build + static server on `http://localhost:5173` (CORS enabled)                    |
| `npm test` / `npm run test:watch`         | Unit tests (Vitest + happy-dom)                                                          |
| `npm run test:e2e`                        | Playwright tests against local fixtures (run `build` first)                              |
| `npm run test:staging`                    | Smoke tests of a real page: set `WFL_STAGING_URL` (see `playwright.staging.config.ts`)   |
| `npm run perf`                            | Fails if a filter change takes over 16 ms with 2,000 items                               |
| `npm run lint` / `npm run typecheck`      | ESLint / TypeScript                                                                      |
| `npm run format` / `npm run format:check` | Prettier                                                                                 |
| `npm run size`                            | Fails if `wfl.min.js` exceeds 25 KB min+gzip                                             |
| `npm run check:english`                   | Fails if any repo text file contains Cyrillic characters                                 |
| `npm run ci`                              | Everything CI runs, in order                                                             |

### Testing a local build on the staging site

1. `npm run dev:serve`
2. In the browser console on the `*.webflow.io` staging page:
   `localStorage.wflDev = 'http://localhost:5173/dist/wfl.js'`, then reload.
3. Clear with `localStorage.removeItem('wflDev')`.

Chrome and Firefox allow `http://localhost` scripts on `https` pages. Safari does not; use a tunnel
(`cloudflared tunnel --url http://localhost:5173` or `ngrok http 5173`) and put the tunnel URL in
`wflDev` instead.

## Releasing

1. Set the version in `package.json` (and `package-lock.json`), move the changelog notes to a
   `## [X.Y.Z]` section, and merge to `main`.
2. Run the **Release** workflow on GitHub with that version. It runs all checks, pushes the tag
   with `dist/`, creates the GitHub release and checks jsDelivr.
3. Change `v` in the Webflow loader snippet and publish. To roll back, change it to the previous
   version and publish.

## Rules

- Everything in this repository is written in English (enforced by `check:english` in CI and in
  the pre-commit hook).
- Never commit secrets or Webflow API tokens. The library runs in the browser and never calls the
  Webflow Data API.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`).

## License

MIT
