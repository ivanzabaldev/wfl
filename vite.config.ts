import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * Shared config. `scripts/build.mjs` runs Vite three times on top of it to produce:
 *   dist/wfl.js      IIFE, unminified (dev mode / debugging)
 *   dist/wfl.min.js  IIFE, minified (production, loaded by the Webflow loader snippet)
 *   dist/wfl.esm.js  ES module (for bundlers)
 */
export default defineConfig({
  define: {
    __WFL_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: 'es2019',
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    reportCompressedSize: false,
    lib: {
      entry: 'src/index.ts',
      name: 'wflBundle',
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
