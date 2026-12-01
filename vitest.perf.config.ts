import { defineConfig } from 'vitest/config';

/** `npm run perf`: timing checks, kept apart from the unit tests. */
export default defineConfig({
  test: { environment: 'node', include: ['tests/perf/**/*.perf.ts'] },
});
