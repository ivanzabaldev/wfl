import { describe, expect, it, vi } from 'vitest';
import { createFeedSource, resolveFeedUrl } from '../../../src/data/feedSource';
import { toItems } from '../../../src/data/parse';
import { FEED_URL, feedPages, mockFetch, withoutPageCount } from '../helpers';

const ALL_IDS = ['red-shoe', 'blue-bag', 'green-hat', 'cafe-mug', 'gold-ring'];
const types = { price: 'number', date: 'date', tags: 'list' } as const;

describe('resolveFeedUrl', () => {
  it('resolves relative feed URLs', () => {
    expect(resolveFeedUrl('/feeds/products', 'https://site.test/shop?x=1')).toBe(FEED_URL);
  });
});

describe('createFeedSource', () => {
  it('loads all pages in parallel when the page count is known', async () => {
    const m = mockFetch(feedPages());
    const items = toItems(
      await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load(),
      { types },
    );

    expect(items.map((i) => i.id)).toEqual(ALL_IDS);
    expect(m.calls).toEqual([FEED_URL, `${FEED_URL}?a1b2c3_page=2`, `${FEED_URL}?a1b2c3_page=3`]);
    expect(m.maxInFlight()).toBe(2);
    expect(items[3]).toMatchObject({ name: 'Café Mug', price: 9.5, tags: ['gift'] });
    expect(items[4]).not.toHaveProperty('date'); // "not a date" is omitted
  });

  it('returns raw values, so each list can apply its own key, types and warnings', async () => {
    const m = mockFetch(feedPages());
    const raw = await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load();
    expect(raw[1]).toMatchObject({ id: 'blue-bag', price: '1200', colors: ['blue', 'navy'] });

    const onWarning = vi.fn();
    expect(toItems(raw, { types, onWarning })[1]).toMatchObject({ price: 1200, tags: ['new'] });
    expect(onWarning.mock.calls).toEqual([
      [{ itemId: 'gold-ring', field: 'date', type: 'date', value: 'not a date' }],
    ]);
    expect(toItems(raw, { key: 'name' })[0]?.id).toBe('Red Shoe');
  });

  it('respects the concurrency limit', async () => {
    const pages: Record<string, string> = {};
    const total = 12;
    for (let n = 1; n <= total; n++) {
      const next = n < total ? `<a class="w-pagination-next" href="?p_page=${n + 1}">Next</a>` : '';
      pages[n === 1 ? FEED_URL : `${FEED_URL}?p_page=${n}`] =
        `<div wfl-item data-id="i${n}"></div>${next}<div class="w-page-count">${n} / ${total}</div>`;
    }
    const m = mockFetch(pages);
    const items = await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load();
    expect(items).toHaveLength(total);
    expect(m.maxInFlight()).toBe(5);
  });

  it('falls back to following Next links when the page count is missing', async () => {
    const pages = feedPages();
    pages[FEED_URL] = withoutPageCount(pages[FEED_URL] ?? '');
    const m = mockFetch(pages);
    const items = await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load();

    expect(items.map((i) => i.id)).toEqual(ALL_IDS);
    expect(m.maxInFlight()).toBe(1);
  });

  it('stops the fallback on a Next-link loop', async () => {
    const m = mockFetch({
      [FEED_URL]:
        '<div wfl-item data-id="a"></div><a class="w-pagination-next" href="?x_page=2">Next</a>',
      [`${FEED_URL}?x_page=2`]:
        '<div wfl-item data-id="b"></div><a class="w-pagination-next" href="?x_page=2">Next</a>',
    });
    const items = await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load();
    expect(items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(m.calls).toHaveLength(2);
  });

  it('loads a single page without pagination', async () => {
    const m = mockFetch({ [FEED_URL]: '<div wfl-item data-id="only"></div>' });
    const items = await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load();
    expect(items).toEqual([{ id: 'only' }]);
    expect(m.calls).toEqual([FEED_URL]);
  });

  it('de-duplicates items across pages, keeping the first', async () => {
    const m = mockFetch({
      [FEED_URL]:
        '<div wfl-item data-id="a" data-v="1"></div><a class="w-pagination-next" href="?q_page=2">Next</a><div class="w-page-count">1 / 2</div>',
      [`${FEED_URL}?q_page=2`]:
        '<div wfl-item data-id="a" data-v="2"></div><div wfl-item data-id="b"></div>',
    });
    const items = toItems(
      await createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } }).load(),
    );
    expect(items).toEqual([{ id: 'a', v: '1' }, { id: 'b' }]);
  });

  it('fails the whole load when one page fails after its retry', async () => {
    const m = mockFetch(feedPages(), { [`${FEED_URL}?a1b2c3_page=3`]: 2 });
    const source = createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch, backoff: 1 } });
    await expect(source.load()).rejects.toMatchObject({ code: 'http', status: 503 });
  });

  it('recovers when a page fails once', async () => {
    const m = mockFetch(feedPages(), { [`${FEED_URL}?a1b2c3_page=2`]: 1 });
    const source = createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch, backoff: 1 } });
    expect((await source.load()).map((i) => i.id)).toEqual(ALL_IDS);
  });

  it('rejects with an abort error when the signal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const m = mockFetch(feedPages());
    const source = createFeedSource({ url: FEED_URL, fetch: { fetch: m.fetch } });
    await expect(source.load(controller.signal)).rejects.toMatchObject({ code: 'abort' });
    expect(m.calls).toHaveLength(0);
  });
});
