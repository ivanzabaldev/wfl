#!/usr/bin/env node
// Fails if dist/wfl.min.js exceeds the bundle-size budget (min+gzip). Run after `npm run build`.
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 25 * 1024;
const FILE = new URL('../dist/wfl.min.js', import.meta.url);

let source;
try {
  source = await readFile(FILE);
} catch {
  console.error('check-size: dist/wfl.min.js not found. Run `npm run build` first.');
  process.exit(1);
}

const gzipped = gzipSync(source, { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
const line = `wfl.min.js: ${kb(source.length)} min, ${kb(gzipped)} min+gzip (budget ${kb(BUDGET_BYTES)})`;

if (gzipped > BUDGET_BYTES) {
  console.error(`check-size: FAIL - ${line}`);
  process.exit(1);
}
console.log(`check-size: OK - ${line}`);
