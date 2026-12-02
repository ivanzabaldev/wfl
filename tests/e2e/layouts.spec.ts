import { expect, test } from '@playwright/test';
import { collectProblems, serveFeed } from './helpers';

test('table without a feed: sortable headers, pills and numbered pages', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/tests/fixtures/table.html');
  const names = page.locator('tbody tr td:first-child');
  await expect(names).toHaveText(['Zoe', 'Adam']);
  await expect(page.locator('.num')).toHaveText(['1', '2', '3']);

  const age = page.locator('th', { hasText: 'Age' });
  await age.focus();
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['Zoe', 'Adam']);
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['Émile', 'Mia']);
  await expect(age).toHaveAttribute('wfl-sort-dir', 'desc');
  await page.locator('th', { hasText: 'Name' }).click();
  await expect(names).toHaveText(['Adam', 'Bob']);

  const engineering = page.getByRole('button', { name: 'Engineering' });
  await expect(engineering).toHaveText('Engineering 3');
  await engineering.click();
  await expect(names).toHaveText(['Adam', 'Bob']);
  await expect(engineering).toHaveAttribute('aria-pressed', 'true');

  // Changing the page brings the top of the list back into view and moves the focus.
  await page.getByRole('button', { name: 'Next' }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 400));
  await page.locator('.num').nth(1).click();
  await expect(names).toHaveText(['Mia']);
  await expect(page.locator('tbody tr').first()).toBeFocused();
  await expect(page.getByRole('button', { name: 'Next' })).toHaveClass('off');
  await expect(page).toHaveURL(/team=Engineering&sort=name:asc&page=2$/);

  await page.goBack();
  await expect(names).toHaveText(['Adam', 'Bob']);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.num')).toHaveCount(3);
  expect(problems).toEqual([]);
});

test('two lists share one feed: external template, static tile, infinite scroll', async ({
  page,
}) => {
  const problems = collectProblems(page);
  const requests = await serveFeed(page);
  await page.goto('/tests/fixtures/infinite.html');

  const strip = page.locator('.strip > *');
  await expect(strip).toHaveText([
    'Promo',
    'Red Shoe (shoes)',
    'Green Hat (hats)',
    'Gold Ring (jewelry)',
    'Café Mug (home)',
    'Blue Bag (bags)',
  ]);
  const tile = strip.nth(1);
  await expect(tile).toHaveClass('tile shoes');
  await expect(tile).toHaveAttribute('href', '/products/red-shoe');
  await expect(tile).toHaveCSS('background-image', /\/images\/Red%20Shoe\.jpg|Red Shoe\.jpg/);
  expect(await tile.evaluate((el: HTMLElement) => el.style.getPropertyValue('--price'))).toBe(
    '49.9',
  );
  expect(requests).toHaveLength(3);

  // Fills the screen (720 px) and stops, then loads more while scrolling.
  const count = page.locator('p[wfl-for]');
  await expect(count).toHaveText('3/5');
  await page.waitForTimeout(200);
  await expect(count).toHaveText('3/5');
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(100);
  }
  await expect(count).toHaveText('5/5');
  await expect(page).toHaveURL(/\?column\.page=5$/);
  expect(problems).toEqual([]);
});

test('two feeds and two Collection Lists merge into one list', async ({ page }) => {
  const problems = collectProblems(page);
  await serveFeed(page);
  const guide = (id: string, name: string) =>
    `<div wfl-item data-id="${id}" data-kind="guide" data-name="${name}"></div>`;
  await page.route('**/feeds/guides*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: guide('red-shoe', 'How to pick a red shoe') + guide('care', 'Bag care'),
    }),
  );
  await page.goto('/tests/fixtures/combined.html');
  const cards = page.locator('[wfl-list] .w-dyn-items').first().locator('.w-dyn-item');
  await expect(cards).toHaveCount(7);
  await expect(page.locator('[wfl-count="total"]')).toHaveText('7');
  // Guides keep their own design; the colliding slug gets a suffix.
  await expect(page.locator('article.guide')).toHaveCount(2);
  await expect(page.locator('article[data-id="red-shoe~2"] h4')).toHaveText(
    'How to pick a red shoe',
  );
  await expect(page.locator('.w-pagination-wrapper').first()).toBeHidden();

  await page.getByLabel('Guides').check();
  await expect(cards).toHaveText(['Bag care', 'How to pick a red shoe']);
  await page.getByPlaceholder('Search').fill('red');
  await expect(cards).toHaveText(['How to pick a red shoe']);
  await page.getByLabel('All').check();
  await expect(cards).toHaveText(['How to pick a red shoe', 'Red Shoe']);
  await expect(page).toHaveURL(/q=red/);
  expect(problems).toEqual([]);
});
