import { expect, test } from '@playwright/test';
import { collectProblems, serveFeed } from './helpers';

const URL_GRID = '/tests/fixtures/grid.html';

test.describe('grid with a feed and load more', () => {
  test('loads, renders cards as designed and loads more without requests', async ({ page }) => {
    const problems = collectProblems(page);
    const requests = await serveFeed(page);
    await page.goto(URL_GRID);
    const cards = page.locator('[wfl-list] > .w-dyn-items > .w-dyn-item');
    await expect(page.getByText('2 of 5')).toBeVisible();
    await expect(cards).toHaveCount(2);
    await expect(page.locator('.native')).toBeHidden();
    await expect(page.getByText('Loading', { exact: true })).toBeHidden();
    await expect(page.getByText('Nothing found')).toBeHidden();
    expect(requests).toHaveLength(3);

    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.getByText('4 of 5')).toBeVisible();
    await expect(page).toHaveURL(/\?page=2$/);
    await expect(cards.nth(2)).toBeFocused();

    const mug = page.locator('[data-id="cafe-mug"]');
    await expect(mug.locator('h2')).toHaveText('Café Mug');
    await expect(mug.locator('a')).toHaveAttribute('href', '/products/cafe-mug');
    await expect(mug.locator('img')).toHaveAttribute('alt', 'Café Mug');
    await expect(mug.locator('img')).not.toHaveAttribute('srcset', /./);
    await expect(mug.locator('.price')).toHaveText('$9.50');
    await expect(mug.locator('time')).toHaveText('Mar 2026');
    await expect(mug.locator('time')).toHaveAttribute('datetime', '2026-03-10');
    await expect(mug.locator('em')).toHaveText(['white']);
    await expect(mug.getByText('Gift idea')).toBeVisible();
    await expect(page.locator('[data-id="green-hat"]').getByText('Gift idea')).toBeHidden();

    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden();
    expect(requests).toHaveLength(3);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'ix2Inits'))).toBe(2);
    expect(problems).toEqual([]);
  });

  test('filters, restores from the URL, and walks back through history', async ({ page }) => {
    await serveFeed(page);
    await page.goto(URL_GRID);
    const names = page.locator('[wfl-list] h2');
    const shoes = page.getByRole('checkbox', { name: 'Shoes' });
    const bags = page.getByRole('checkbox', { name: 'Bags' });
    const visual = page.locator('.w-checkbox-input');
    await expect(shoes).toBeEnabled();

    await page.getByText('Shoes', { exact: true }).click();
    await expect(names).toHaveText(['Red Shoe']);
    await expect(page).toHaveURL(/\?category=Shoes$/);
    await expect(visual.first()).toHaveClass(/w--redirected-checked/);
    await expect(page.locator('[wfl-facet-count]')).toHaveText(['1', '1']);

    await page.getByText('Bags', { exact: true }).click();
    await expect(names).toHaveText(['Red Shoe', 'Blue Bag']);
    await expect(page).toHaveURL(/\?category=Shoes,Bags$/);

    await page.reload();
    await expect(names).toHaveText(['Red Shoe', 'Blue Bag']);
    await expect(shoes).toBeChecked();
    await expect(bags).toBeChecked();
    await expect(visual.nth(1)).toHaveClass(/w--redirected-checked/);

    await page.goBack();
    await expect(names).toHaveText(['Red Shoe']);
    await expect(bags).not.toBeChecked();
    await expect(visual.nth(1)).not.toHaveClass(/w--redirected-checked/);
    expect(await page.locator('link[rel=canonical]').getAttribute('href')).toBe(
      'https://example.com/shop',
    );

    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page).toHaveURL(/grid\.html$/);
    await expect(page.getByText('2 of 5')).toBeVisible();
  });

  test('search, tags, generated options, sorting and the empty state', async ({ page }) => {
    await serveFeed(page);
    await page.goto(URL_GRID);
    const names = page.locator('[wfl-list] h2');
    const search = page.getByLabel('Search');
    await expect(search).toBeEnabled();

    await search.fill('cafe');
    await expect(names).toHaveText(['Café Mug']);
    await search.press('Enter');
    expect(await page.evaluate(() => Reflect.get(window, 'formsSent'))).toBe(0);

    await search.fill('zzz');
    const empty = page.getByText('Nothing found');
    await expect(empty).toBeVisible();
    await expect(empty).toHaveCSS('display', 'flex');
    await page.locator('[wfl-tag-remove]').click();
    await expect(search).toHaveValue('');
    await expect(empty).toBeHidden();

    await page.getByLabel('Color').selectOption('navy');
    await expect(names).toHaveText(['Blue Bag']);
    await expect(page.locator('[wfl-tag-label]')).toHaveText(['navy']);
    await page.getByRole('button', { name: 'Clear' }).click();

    await page.getByLabel('Sort').selectOption('Cheapest');
    await expect(names).toHaveText(['Café Mug', 'Green Hat']);
    await page.getByLabel('Sort').selectOption('Featured');
    await expect(names).toHaveText(['Red Shoe', 'Blue Bag']);
  });

  test('a second visit uses the cache', async ({ page }) => {
    const requests = await serveFeed(page);
    await page.goto(URL_GRID);
    await expect(page.getByText('2 of 5')).toBeVisible();
    await page.reload();
    await expect(page.getByText('2 of 5')).toBeVisible();
    expect(requests).toHaveLength(3);
  });

  test('keeps the native list when the feed fails', async ({ page }) => {
    await page.route('**/feeds/products*', (route) => route.fulfill({ status: 404 }));
    await page.goto(URL_GRID + '?q=anything');
    await expect(page.getByText('Could not load')).toBeVisible();
    await expect(page.getByText('Loading', { exact: true })).toBeHidden();
    await expect(page.locator('[wfl-list] h2')).toHaveText(['Red Shoe', 'Blue Bag']);
    await expect(page.locator('[wfl-list] h2').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Next' })).toBeVisible();
  });
});
