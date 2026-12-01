import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const pageUrl = process.env.WFL_STAGING_URL ?? '';

test.skip(!pageUrl, 'Set WFL_STAGING_URL to a page with a wfl list');

test.beforeEach(async ({ page }) => {
  if (!process.env.WFL_LOCAL) return;
  const body = readFileSync(new URL('../../dist/wfl.min.js', import.meta.url), 'utf8');
  await page.route(/\/wfl(\.min)?\.js(\?|$)/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body }),
  );
});

async function open(page: Page): Promise<void> {
  const url = new URL(pageUrl);
  url.searchParams.set('wfl-debug', '1');
  await page.goto(url.href);
  await page.waitForFunction(
    () => {
      const lists = Array.from(document.querySelectorAll('[wfl-list]'));
      return (
        lists.length > 0 &&
        lists.every((el) => /ready|error/.test(el.getAttribute('wfl-state') ?? ''))
      );
    },
    undefined,
    { timeout: 30_000 },
  );
}

test('every list loads all its items without errors or setup warnings', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().includes('[wfl')) {
      problems.push(message.text());
    }
  });
  await open(page);

  const lists = await page.evaluate(() =>
    Array.from(window.wfl?.instances.values() ?? [], (list) => ({
      name: list.name,
      items: list.items.length,
      state: list.element.getAttribute('wfl-state'),
    })),
  );
  console.log(lists);
  for (const list of lists) {
    expect(list.state, list.name).toContain('ready');
    expect(list.items, list.name).toBeGreaterThan(0);
  }
  expect(problems).toEqual([]);
});

test('a search narrows the first list, reaches the URL and can be cleared', async ({ page }) => {
  await open(page);
  const total = await page.evaluate(() => {
    const list = [...(window.wfl?.instances.values() ?? [])][0];
    list?.setSearch('wfl-no-such-item');
    return list?.items.length;
  });
  const results = () =>
    page.evaluate(() => [...(window.wfl?.instances.values() ?? [])][0]?.results.length);
  expect(await results()).toBe(0);
  if (await page.evaluate(() => !document.querySelector('[wfl-list][wfl-url="false"]'))) {
    expect(page.url()).toContain('wfl-no-such-item');
  }
  await page.evaluate(() => [...(window.wfl?.instances.values() ?? [])][0]?.clear());
  expect(await results()).toBe(total);
});

test('the canonical link has no query string', async ({ page }) => {
  await open(page);
  const canonical = page.locator('link[rel="canonical"]');
  if (await canonical.count()) {
    expect(await canonical.first().getAttribute('href')).not.toContain('?');
  }
});
