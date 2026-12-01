import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const read = (n: number) =>
  readFileSync(new URL(`../fixtures/feed/products-${n}.html`, import.meta.url), 'utf8');

/** Serves the feed fixtures at /feeds/products and records the requests. */
export async function serveFeed(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/feeds/products*', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    const n = Number(url.searchParams.get('a1b2c3_page') ?? 1);
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: read(n) });
  });
  await page.route('**/*.jpg', (route) => route.fulfill({ status: 204 }));
  return requests;
}

/** Collects uncaught errors and wfl warnings. */
export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[wfl')) problems.push(message.text());
  });
  return problems;
}
