import { describe, expect, it } from 'vitest';
import {
  buildPageUrl,
  findPageParam,
  parsePageCount,
  readPagination,
} from '../../../src/data/pagination';
import { FEED_URL, fixture, withoutPageCount } from '../helpers';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('findPageParam', () => {
  it('finds the generated *_page key', () => {
    expect(findPageParam('https://x.test/feed?utm=1&f9e8d7_page=2')).toBe('f9e8d7_page');
  });

  it('returns null without one', () => {
    expect(findPageParam('https://x.test/feed?page=2')).toBeNull();
    expect(findPageParam('not a url')).toBeNull();
  });
});

describe('parsePageCount', () => {
  it.each([
    ['1 / 5', { current: 1, total: 5 }],
    ['1/5', { current: 1, total: 5 }],
    ['  2 /  12 ', { current: 2, total: 12 }],
  ])('parses %j', (text, expected) => {
    expect(parsePageCount(text)).toEqual(expected);
  });

  it.each([null, undefined, '', '5', 'a / b', '1 / 0', '6 / 5', '1 / 2 / 3', '1.5 / 3'])(
    'rejects %j',
    (text) => {
      expect(parsePageCount(text)).toBeNull();
    },
  );
});

describe('buildPageUrl', () => {
  it('sets the page param and keeps others', () => {
    expect(buildPageUrl('https://x.test/feed?lang=en', 'abc_page', 3)).toBe(
      'https://x.test/feed?lang=en&abc_page=3',
    );
  });
});

describe('readPagination', () => {
  it('reads next link, param and count from page 1', () => {
    expect(readPagination(parse(fixture('products-1.html')), FEED_URL)).toEqual({
      nextUrl: `${FEED_URL}?a1b2c3_page=2`,
      param: 'a1b2c3_page',
      count: { current: 1, total: 3 },
    });
  });

  it('has no next link on the last page', () => {
    const info = readPagination(parse(fixture('products-3.html')), `${FEED_URL}?a1b2c3_page=3`);
    expect(info.nextUrl).toBeNull();
    expect(info.param).toBeNull();
  });

  it('tolerates a missing page count', () => {
    const info = readPagination(parse(withoutPageCount(fixture('products-1.html'))), FEED_URL);
    expect(info.count).toBeNull();
    expect(info.nextUrl).toBe(`${FEED_URL}?a1b2c3_page=2`);
  });

  it('handles a page without pagination', () => {
    expect(readPagination(parse('<div wfl-item data-id="a"></div>'), FEED_URL)).toEqual({
      nextUrl: null,
      param: null,
      count: null,
    });
  });
});
