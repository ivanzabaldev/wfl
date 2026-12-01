import { describe, expect, it } from 'vitest';
import type { Item } from '../../../src/data/source';
import { createEngine } from '../../../src/engine';
import { normalizeSort } from '../../../src/engine/sort';
import type { EngineOptions, FilterState } from '../../../src/engine/types';
import { def, state } from './helpers';

const ITEMS: Item[] = [
  { id: 'a', name: 'Red Shoes', category: 'Shoes', tags: ['new', 'sale'], price: 50 },
  { id: 'b', name: 'Blue Shoes', category: 'shoes', tags: ['new'], price: 80 },
  { id: 'c', name: 'Café Bag', category: 'bags', tags: ['sale'], price: 120 },
  { id: 'd', name: 'Plain Hat', category: 'hats', tags: [] },
];

function ids(s: Partial<FilterState>, options: EngineOptions = {}, items = ITEMS): string {
  return createEngine(items, options)
    .query(state(s))
    .results.map((i) => i.id)
    .join('');
}

describe('filtering', () => {
  it('returns everything in feed order without filters', () => {
    expect(ids({})).toBe('abcd');
  });

  it('any = OR, all = AND within a field', () => {
    const values = { tags: ['new', 'sale'] };
    expect(ids({ values }, { filters: [def('tags')] })).toBe('abc');
    expect(ids({ values }, { filters: [def('tags', { match: 'all' })] })).toBe('a');
  });

  it('combines fields with AND and ignores case', () => {
    const filters = [def('tags'), def('category')];
    expect(ids({ values: { tags: ['SALE'], category: ['SHOES'] } }, { filters })).toBe('a');
  });

  it('ignores state for unknown filters and matches nothing for unknown values', () => {
    expect(ids({ values: { nope: ['x'] } }, { filters: [def('category')] })).toBe('abcd');
    expect(ids({ values: { category: ['x'] } }, { filters: [def('category')] })).toBe('');
  });

  it('eq does not match substrings, contains does', () => {
    const items = [
      { id: '1', g: 'men' },
      { id: '2', g: 'women' },
    ];
    expect(ids({ values: { g: ['men'] } }, { filters: [def('g')] }, items)).toBe('1');
    const filters = [def('g', { op: 'contains' })];
    expect(ids({ values: { g: ['men'] } }, { filters }, items)).toBe('12');
  });

  it('does not split commas in text fields', () => {
    const items = [{ id: '1', author: 'Smith, John' }];
    const s = { values: { author: ['smith, john'] } };
    expect(ids(s, { filters: [def('author')] }, items)).toBe('1');
    expect(ids(s, { filters: [def('author')], types: { author: 'list' } }, items)).toBe('');
  });

  it('gte, lte and range options; several brackets combine with OR', () => {
    const op = (o: 'gte' | 'lte' | 'range', ...price: string[]) =>
      ids({ values: { price } }, { filters: [def('price', { op: o })] });
    expect(op('gte', '80')).toBe('bc');
    expect(op('lte', '80')).toBe('ab');
    expect(op('range', '0-50', '100-200')).toBe('ac');
    expect(op('range', 'garbage')).toBe('');
  });

  it('ranges are inclusive, skip missing values and ignore unreadable bounds', () => {
    const range = (min?: string, max?: string) =>
      ids({ ranges: { price: { ...(min && { min }), ...(max && { max }) } } });
    expect(range('50', '80')).toBe('ab');
    expect(range('51')).toBe('bc');
    expect(range(undefined, '1000')).toBe('abc');
    expect(range('100', '10')).toBe('');
    expect(range('abc')).toBe('abcd');
  });

  it('infers numbers and dates for ranges', () => {
    const items = [
      { id: '1', n: '9', d: '2026-01-31T18:00:00Z' },
      { id: '2', n: '10', d: '2026-02-01' },
    ];
    expect(ids({ ranges: { n: { min: '10' } } }, {}, items)).toBe('2');
    expect(ids({ ranges: { d: { max: '2026-01-31' } } }, {}, items)).toBe('1');
  });
});

describe('search', () => {
  it('needs every word, ignores case and diacritics', () => {
    const searchFields = ['name', 'category'];
    expect(ids({ search: 'CAFE' }, { searchFields })).toBe('c');
    expect(ids({ search: 'shoe red' }, { searchFields })).toBe('a');
    expect(ids({ search: 'red hats' }, { searchFields })).toBe('');
    expect(ids({ search: '   ' }, { searchFields })).toBe('abcd');
  });

  it('does not match across two values', () => {
    const items = [{ id: '1', x: 'ab', y: 'cd' }];
    expect(ids({ search: 'bc' }, { searchFields: ['x', 'y'] }, items)).toBe('');
  });

  it('searches all text fields by default, but not URLs', () => {
    const items = [{ id: '1', name: 'Shoe', url: '/products/shoe', image: 'https://cdn.test/x' }];
    expect(ids({ search: 'shoe' }, {}, items)).toBe('1');
    expect(ids({ search: 'products' }, {}, items)).toBe('');
    expect(ids({ search: 'cdn' }, {}, items)).toBe('');
  });
});

describe('sort', () => {
  it('sorts numbers by value, missing values last in both directions', () => {
    expect(ids({ sort: 'price:asc' })).toBe('abcd');
    expect(ids({ sort: 'price:desc' })).toBe('cbad');
    const items = [
      { id: '1', n: '100' },
      { id: '2', n: '' },
      { id: '3', n: '9' },
    ];
    expect(ids({ sort: 'n:asc' }, {}, items)).toBe('312');
    expect(ids({ sort: 'n:desc' }, {}, items)).toBe('132');
  });

  it('is stable in both directions and supports several keys', () => {
    const items = [
      { id: '1', g: 'x', n: 1 },
      { id: '2', g: 'y', n: 2 },
      { id: '3', g: 'x', n: 2 },
    ];
    expect(ids({ sort: 'g:asc' }, {}, items)).toBe('132');
    expect(ids({ sort: 'g:desc' }, {}, items)).toBe('213');
    expect(ids({ sort: 'g:asc,n:desc' }, {}, items)).toBe('312');
  });

  it('sorts text naturally', () => {
    const items = ['Item 10', 'item 2', 'Émile', 'Zed'].map((t, i) => ({ id: String(i), t }));
    expect(ids({ sort: 't' }, { locale: 'en' }, items)).toBe('2103');
  });

  it('keeps the feed order for invalid specs', () => {
    expect(ids({ sort: 'price:sideways' })).toBe('abcd');
    expect(normalizeSort(' main-price , date:DESC, x:bad')).toBe('mainPrice:asc,date:desc');
  });
});

describe('facet counts', () => {
  const items: Item[] = [
    { id: '1', category: 'shoes', color: 'red', price: 10 },
    { id: '2', category: 'shoes', color: 'blue', price: 20 },
    { id: '3', category: 'bags', color: 'red', price: 30 },
    { id: '4', category: 'hats', color: 'blue', price: 40 },
  ];
  const filters = [def('category'), def('color')];
  const counts = (s: Partial<FilterState>, key: string, options: string[], f = filters) => {
    const { count } = createEngine(items, { filters: f }).query(state(s));
    return options.map((o) => count(key, o));
  };

  it('ignores the own selection of an any filter', () => {
    const s = { values: { category: ['shoes'] } };
    expect(counts(s, 'category', ['shoes', 'bags', 'hats'])).toEqual([2, 1, 1]);
    expect(counts(s, 'color', ['red', 'blue'])).toEqual([1, 1]);
  });

  it('keeps the other filters', () => {
    const s = { values: { category: ['shoes'], color: ['red'] } };
    expect(counts(s, 'category', ['shoes', 'bags', 'hats'])).toEqual([1, 1, 0]);
    expect(counts(s, 'color', ['red', 'blue'])).toEqual([1, 1]);
  });

  it('applies ranges and counts bracket options', () => {
    const f = [...filters, def('price', { op: 'range' })];
    const s = { ranges: { price: { max: '30' } }, values: { price: ['0-10'] } };
    expect(counts(s, 'category', ['shoes', 'hats'], f)).toEqual([1, 0]);
    expect(counts(s, 'price', ['0-20', '40-50'], f)).toEqual([2, 0]);
  });

  it('adds the option to the selection of an all filter', () => {
    const tagged = [
      { id: '1', tags: ['a', 'b'] },
      { id: '2', tags: ['a'] },
      { id: '3', tags: ['b', 'c'] },
    ];
    const { count } = createEngine(tagged, { filters: [def('tags', { match: 'all' })] }).query(
      state({ values: { tags: ['a'] } }),
    );
    expect(['a', 'b', 'c'].map((t) => count('tags', t))).toEqual([2, 1, 0]);
  });

  it('returns 0 for unknown filters', () => {
    expect(counts({}, 'nope', ['x'])).toEqual([0]);
  });

  it('agrees with a brute-force version on generated data', () => {
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const pick = (prefix: string, n: number) => prefix + rand(n);
    const data: Item[] = Array.from({ length: 200 }, (_, i) => ({
      id: `i${i}`,
      cat: pick('c', 4),
      tags: Array.from({ length: rand(4) }, () => pick('t', 5)),
      price: rand(100),
    }));
    const defs = [def('cat'), def('tags', { match: 'all' }), def('price', { op: 'gte' })];
    const options: Record<string, string[]> = {
      cat: ['c0', 'c1', 'c2', 'c3'],
      tags: ['t0', 't1', 't2', 't3', 't4'],
      price: ['20', '60'],
    };
    const engine = createEngine(data, { filters: defs });

    for (let round = 0; round < 60; round++) {
      const values: Record<string, string[]> = {};
      for (const [key, all] of Object.entries(options)) {
        values[key] = all.filter(() => rand(4) === 0);
      }
      const s = state({ values, ranges: rand(2) ? { price: { min: '10', max: '90' } } : {} });
      const { count } = engine.query(s);

      for (const { key, match } of defs) {
        for (const option of options[key] ?? []) {
          const own = match === 'any' ? [option] : [...(values[key] ?? []), option];
          const expected = engine.query({ ...s, values: { ...values, [key]: own } });
          expect(count(key, option)).toBe(expected.results.length);
        }
      }
    }
  });
});

describe('extent and distinct', () => {
  it('reads numeric bounds', () => {
    const engine = createEngine(ITEMS);
    expect(engine.extent('price')).toEqual([50, 120]);
    expect(engine.extent('name')).toBeNull();
    expect(engine.extent('missing')).toBeNull();
  });

  it('lists distinct values, first spelling wins', () => {
    const engine = createEngine(ITEMS, { locale: 'en' });
    expect(engine.distinct('category')).toEqual(['bags', 'hats', 'Shoes']);
    expect(engine.distinct('tags')).toEqual(['new', 'sale']);
  });
});
