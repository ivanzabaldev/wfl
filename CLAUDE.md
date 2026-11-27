# CLAUDE.md — Webflow CMS List Library (`wfl`)

A small, stable, front-end-only library that replaces Finsweet Attributes (List Load / Filter / Sort) on our Webflow site.

## Repository

- GitHub: `https://github.com/ivanzabaldev/wfl` (default branch `main`). The repo was renamed from `filters` to `wfl`; the local folder may still be called `filters`.
- Use the new name `wfl` in every URL (jsDelivr, `package.json`, README, examples).

## LANGUAGE RULE — ENGLISH ONLY (mandatory)

**Everything committed to this repository must be in English.** No Russian or any other language, anywhere:

- code, identifiers, comments, JSDoc;
- documentation, README, CHANGELOG, examples, fixtures, test names and test data;
- log, warning and error messages;
- commit messages, branch names, tags, PR titles and descriptions, issue text, release notes.

The person you work with may write to you in Russian. That is fine for chat, but **translate everything into English before it goes into a file, a commit, a branch name or a PR**. If you are unsure of a translation, still write English and mention it in chat.

Enforce it automatically:

- add `scripts/check-english.mjs` that fails if any tracked text file contains Cyrillic characters (Unicode range U+0400–U+04FF), excluding `node_modules/` and `dist/`;
- run it in CI and in a pre-commit hook (`npm run check:english`).

## How we sync (planning side ↔ Claude Code)

Planning and research happen outside this repo, in a separate Claude chat. That chat writes Markdown files directly into this repo.

- **`docs/planning/`** — specs written by the planning side. Treat them as requirements. Do not rewrite them unless asked; if something in them is wrong or unclear, note it in `docs/PROGRESS.md` under "Questions for planning" and in chat.
- **`docs/PROGRESS.md`** — written by you (Claude Code). Keep it current after every milestone or meaningful session:
  - milestone status (from the build order in the spec);
  - decisions you made and why;
  - deviations from the spec;
  - questions for planning;
  - what to test next on Webflow.
- When a planning file changes, re-read it before continuing and reconcile `PROGRESS.md`.
- `CLAUDE.md` is also maintained from the planning side; you may propose edits in chat.

## Specs (read these first)

@docs/planning/library-spec.md
@docs/planning/hosting-and-release.md
@docs/planning/webflow-setup-and-seo.md

## Working rules

- Follow the build order (milestones) in `library-spec.md`. After each milestone: run tests, update docs and `PROGRESS.md`, check the bundle-size budget.
- Never put Webflow API tokens or any secrets in the repo or the browser bundle.
- Commit or push only when asked. Use Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`), in English.
