# Hosting and release

How the built library reaches the Webflow site, how to test unreleased builds, and how to release and roll back.

## 1. Hosting

Default: **public GitHub repo + jsDelivr.**

- URL format: `https://cdn.jsdelivr.net/gh/ivanzabaldev/wfl@<version>/dist/wfl.min.js`
- jsDelivr serves repository files as they are at the tag, so **`dist/` must exist in the commit each release tag points to**.
- Approved approach: `dist/` stays in `.gitignore` on `main`; the release workflow force-adds `dist/` (`git add -f dist`) in a release commit that only the tag points to (it does not land on `main`).
- The repo must be public for jsDelivr. The code is visible in the browser anyway, so nothing secret may ever be in the repo (no API tokens, no `.env` with real values).

Alternative (only if the repo must stay private): deploy `dist/wfl.min.js` as a static file of a Webflow Cloud app on the site's own domain (e.g. `/app/wfl.min.js`). Keep the build output identical so only the URL changes.

Do **not** paste the library inline into Webflow custom code: length limits, no versioning, no rollback.

## 2. Loader snippet (Webflow → Site settings → Custom code → Footer)

```html
<script>
  (function () {
    var v = '1.0.0'; // pinned release
    var dev = null;
    try { dev = localStorage.getItem('wflDev'); } catch (e) {}
    var s = document.createElement('script');
    s.src = dev || 'https://cdn.jsdelivr.net/gh/ivanzabaldev/wfl@' + v + '/dist/wfl.min.js';
    s.defer = true;
    document.head.appendChild(s);
  })();
</script>
```

- Ship this snippet as `examples/loader.html` and document it in `docs/setup-guide.md`.
- Dev mode: in the browser console on the staging site run
  `localStorage.wflDev = 'http://localhost:5173/dist/wfl.js'` (clear with `localStorage.removeItem('wflDev')`). Only that browser loads the local build.
- Provide `npm run dev:serve`: watch build + static server for `dist/` on port 5173 with CORS enabled. If the browser blocks `http://localhost` on the `https` staging page, document using a tunnel (cloudflared or ngrok).

## 3. Versioning

- SemVer. Breaking attribute changes → major.
- Never use `@main` or `@latest` on the live site: CDN caching makes updates unpredictable.
- Keep `CHANGELOG.md` (Keep a Changelog format).

## 4. Release flow (GitHub Actions)

1. PR → CI: lint, typecheck, unit tests, build, bundle-size check, English-only check (see `CLAUDE.md`).
2. Merge to `main`.
3. Create tag `vX.Y.Z` (manual or via a release workflow).
4. Release workflow: build → force-add `dist/` in a release commit (not on `main`) → point the tag at that commit → create a GitHub Release with notes from `CHANGELOG.md`.
   After the first release, verify that `https://cdn.jsdelivr.net/gh/ivanzabaldev/wfl@<version>/dist/wfl.min.js` returns the file.
5. Optionally call the jsDelivr purge API for the new version path.
6. In Webflow: change `v` in the loader snippet → publish.

## 5. Rollback

Change `v` in the loader snippet back to the previous version → publish. Takes about a minute. Document this in `docs/setup-guide.md`.
