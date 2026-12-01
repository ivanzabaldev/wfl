import { defineConfig, devices } from '@playwright/test';

/**
 * Manual smoke test of a real page before a release (not part of CI):
 *   WFL_STAGING_URL=https://your-site.webflow.io/products npm run test:staging
 * Set WFL_LOCAL=1 to test the local build (run `npm run build` first) instead of the published one.
 */
export default defineConfig({
  testDir: 'tests/staging',
  reporter: 'list',
  timeout: 60_000,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
