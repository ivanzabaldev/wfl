import { defineConfig, devices } from '@playwright/test';

const PORT = 5174;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Serves the repo root statically (fixtures + dist). Requires `npm run build` first.
  webServer: {
    command: `node scripts/static-server.mjs --port ${PORT}`,
    url: `http://localhost:${PORT}/tests/fixtures/smoke.html`,
    reuseExistingServer: !process.env.CI,
  },
});
