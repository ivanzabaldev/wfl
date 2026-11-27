#!/usr/bin/env node
// English-only check (see CLAUDE.md, "LANGUAGE RULE").
// Fails if any tracked or not-yet-ignored text file contains Cyrillic characters (U+0400-U+04FF).
//
// Usage:
//   node scripts/check-english.mjs            check the whole working tree
//   node scripts/check-english.mjs --staged   check only staged files (pre-commit hook)
//   node scripts/check-english.mjs a.md b.ts  check the given files
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

// Built from code points so this file itself stays free of Cyrillic characters.
const CYRILLIC = new RegExp(`[${String.fromCharCode(0x0400)}-${String.fromCharCode(0x04ff)}]`);
const EXCLUDED_PREFIXES = ['node_modules/', 'dist/'];

function gitFiles(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
}

function listFiles(argv) {
  const explicit = argv.filter((a) => !a.startsWith('--'));
  if (explicit.length) return explicit;
  if (argv.includes('--staged')) {
    return gitFiles(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']);
  }
  return gitFiles(['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
}

function isBinary(buf) {
  // Treat files with a NUL byte in the first 8 KB as binary.
  return buf.subarray(0, 8000).includes(0);
}

const files = listFiles(process.argv.slice(2)).filter(
  (f) => !EXCLUDED_PREFIXES.some((p) => f.startsWith(p) || f.includes(`/${p}`)),
);

const hits = [];
for (const file of files) {
  let buf;
  try {
    if (!statSync(file).isFile()) continue;
    buf = readFileSync(file);
  } catch {
    continue; // deleted or unreadable
  }
  if (isBinary(buf)) continue;

  const lines = buf.toString('utf8').split(/\r?\n/);
  lines.forEach((text, i) => {
    const m = CYRILLIC.exec(text);
    if (m) hits.push(`${file}:${i + 1}:${m.index + 1}: ${text.trim().slice(0, 120)}`);
  });
}

if (hits.length) {
  console.error(
    'check-english: Cyrillic characters found. Everything in this repo must be in English.\n',
  );
  for (const h of hits) console.error(`  ${h}`);
  console.error(`\n${hits.length} line(s) in violation.`);
  process.exit(1);
}
console.log(`check-english: OK (${files.length} files checked)`);
