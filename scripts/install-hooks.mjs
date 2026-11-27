#!/usr/bin/env node
// Points git at the versioned hooks in .githooks/. Runs on `npm install` (prepare).
// Silently skips when not inside a git work tree (e.g. CI tarballs) or in CI.
import { execFileSync } from 'node:child_process';

if (process.env.CI) process.exit(0);

try {
  execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // Not a git repository, or git is not installed: nothing to do.
}
