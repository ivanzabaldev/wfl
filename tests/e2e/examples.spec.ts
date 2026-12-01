import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { collectProblems } from './helpers';

const read = (name: string) =>
  readFileSync(new URL(`../../examples/${name}`, import.meta.url), 'utf8');

test('the documented example pages work as they are', async ({ page }) => {
  const problems = collectProblems(page);
  const feed = read('feed-page.html');
  const extra = `<div wfl-item data-id="blue-bag" data-name="Blue Bag" data-category="bags"
    data-price="1200" data-date="2026-02-01" data-new="false" data-url="/products/blue-bag"></div>`;
  await page.route('**/feeds/products*', (route) => {
    const first = !route.request().url().includes('_page');
    return route.fulfill({
      contentType: 'text/html',
      body: first ? feed.replace('1 / 3', '1 / 2') : extra,
    });
  });
  await page.route('https://example.com/**', (route) => route.abort());
  await page.route('**/listing', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en-US"><body>${read('listing-page.html')}
        <script src="/dist/wfl.min.js" defer></script></body></html>`,
    }),
  );

  // Debug mode: the examples must not cause any setup warnings either.
  await page.addInitScript(() => localStorage.setItem('wflDebug', '1'));
  page.removeAllListeners('console');
  page.on('console', (message) => {
    if (message.type() === 'warning') problems.push(message.text());
  });
  await page.goto('/listing');

  const names = page.locator('h3');
  await expect(names).toHaveText(['Red Shoe', 'Blue Bag']);
  const bag = page.locator('[data-id="blue-bag"]');
  await expect(bag).toContainText('$1,200');
  await expect(bag.getByText('New')).toBeHidden();
  await expect(bag.getByText('On sale')).toHaveCount(0);
  await expect(page.getByText('Showing 2 of 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden();
  await expect(page.getByLabel('Highest price')).toHaveAttribute('max', '1200');

  const clear = page.getByRole('button', { name: 'Clear all' });
  await expect(clear).toBeHidden();
  await page.getByRole('button', { name: 'Bags (1)' }).click();
  await expect(names).toHaveText(['Blue Bag']);
  await clear.click();
  await page.getByRole('checkbox', { name: 'On sale' }).check();
  await expect(names).toHaveText(['Red Shoe']);
  await page.locator('[wfl-tag-remove]').click();
  await page.getByLabel('Lowest price').fill('100');
  await expect(names).toHaveText(['Blue Bag']);
  expect(problems).toEqual([]);
});
