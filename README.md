# wfl — Webflow List

A small, front-end-only library that loads, filters, sorts and paginates Webflow CMS Collection
Lists, configured entirely with `wfl-*` HTML attributes. It replaces Finsweet Attributes
(List Load / Filter / Sort).

> Status: early development. See [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Install on Webflow

Paste [`examples/loader.html`](examples/loader.html) into Site settings → Custom code → Footer.
It loads a pinned version from jsDelivr:

```
https://cdn.jsdelivr.net/gh/ivanzabaldev/filters@<version>/dist/wfl.min.js
```

Designer docs (coming in milestone 9): `docs/attributes.md`, `docs/setup-guide.md`,
`docs/migration-from-finsweet.md`.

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
| `npm run lint` / `npm run typecheck`      | ESLint / TypeScript                                                                      |
| `npm run format` / `npm run format:check` | Prettier                                                                                 |
| `npm run size`                            | Fails if `wfl.min.js` exceeds 15 KB min+gzip                                             |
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

## Rules

- Everything in this repository is written in English (enforced by `check:english` in CI and in
  the pre-commit hook).
- Never commit secrets or Webflow API tokens. The library runs in the browser and never calls the
  Webflow Data API.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`).

## License

MIT
