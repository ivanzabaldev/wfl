#!/usr/bin/env node
// Builds the three distribution files from vite.config.ts.
// Pass --watch to rebuild on change (used by `npm run dev:serve`).
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const watch = process.argv.includes('--watch');

/** @type {Array<{ entry: string; format: 'iife' | 'es'; fileName: string; minify: boolean }>} */
const targets = [
  { entry: 'src/index.ts', format: 'iife', fileName: 'wfl.js', minify: false },
  { entry: 'src/index.ts', format: 'iife', fileName: 'wfl.min.js', minify: true },
  { entry: 'src/esm.ts', format: 'es', fileName: 'wfl.esm.js', minify: false },
];

await rm(new URL('../dist', import.meta.url), { recursive: true, force: true });

for (const t of targets) {
  await build({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    logLevel: watch ? 'warn' : 'info',
    build: {
      minify: t.minify,
      watch: watch ? {} : null,
      lib: {
        entry: t.entry,
        name: 'wflBundle',
        formats: [t.format],
        fileName: () => t.fileName,
      },
    },
  });
}
