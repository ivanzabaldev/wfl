import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

test('minified bundle loads and exposes window.wfl', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/tests/fixtures/smoke.html');
  await page.waitForFunction(() => window.wfl !== undefined);

  const version = await page.evaluate(() => window.wfl?.version);
  expect(version).toBe(pkg.version);
  expect(errors).toEqual([]);
});
