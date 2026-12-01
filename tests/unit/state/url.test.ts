import { describe, expect, it } from 'vitest';
import { emptyState, type FilterState } from '../../../src/engine/types';
import {
  buildSearch,
  joinValues,
  readUrlState,
  splitValues,
  type UrlSchema,
} from '../../../src/state/url';

const schema: UrlSchema = { prefix: '', filters: ['category', 'price:gte'], ranges: ['price'] };
const defaults = emptyState();
const make = (overrides: Partial<FilterState>): FilterState => ({ ...emptyState(), ...overrides });

describe('URL state', () => {
  it('writes the documented format', () => {
    const state = make({
      values: { category: ['shoes', 'bags'] },
      ranges: { price: { min: '10', max: '200' } },
      search: 'red',
      sort: 'price:asc',
      page: 2,
    });
    expect(buildSearch('', schema, state, defaults)).toBe(
      '?category=shoes,bags&price=10-200&q=red&sort=price:asc&page=2',
    );
  });

  it('round-trips awkward values', () => {
    const state = make({
      values: { category: ['a, b', 'c\\d', 'x&y=z', 'été', '100%', '+'], 'price:gte': ['5'] },
      ranges: { price: { min: '-5' } },
      search: 'a & b + c',
    });
    const search = buildSearch('', schema, state, defaults);
    expect(readUrlState(search, schema, defaults)).toEqual(state);
  });

  it('keeps other parameters exactly as they are', () => {
    const out = buildSearch(
      '?utm_source=a%20b&category=x&flag&page=3',
      schema,
      make({ search: 'q' }),
      defaults,
    );
    expect(out).toBe('?utm_source=a%20b&flag&q=q');
    expect(buildSearch('?category=x', schema, defaults, defaults)).toBe('');
  });

  it('can express "cleared" when the defaults are not empty', () => {
    const preset = make({ values: { category: ['shoes'] }, sort: 'date:desc' });
    const cleared = make({ values: { category: [] } });
    const search = buildSearch('', schema, cleared, preset);
    expect(search).toBe('?category=&sort=');
    expect(readUrlState(search, schema, preset)).toMatchObject({
      values: { category: [] },
      sort: '',
    });
    expect(readUrlState('', schema, preset)).toMatchObject({ values: { category: ['shoes'] } });
  });

  it('prefixes parameters for pages with several lists', () => {
    const prefixed = { ...schema, prefix: 'products' };
    const search = buildSearch('?posts.q=x', prefixed, make({ search: 'y', page: 2 }), defaults);
    expect(search).toBe('?posts.q=x&products.q=y&products.page=2');
    expect(readUrlState(search, prefixed, defaults).search).toBe('y');
  });

  it('avoids clashes with reserved names, and between values and ranges', () => {
    const clash: UrlSchema = { prefix: '', filters: ['page', 'price'], ranges: ['price'] };
    const state = make({
      values: { page: ['home'], price: ['5'] },
      ranges: { price: { min: '1' } },
    });
    const search = buildSearch('', clash, state, defaults);
    expect(search).toBe('?f:page=home&price=5&price:range=1-');
    expect(readUrlState(search, clash, defaults)).toEqual(state);
  });

  it('ignores unknown parameters and invalid values', () => {
    const state = readUrlState('?__proto__=x&page=-1&price=abc&q=%E0%A4%A', schema, defaults);
    expect(state).toMatchObject({ page: 1, ranges: { price: {} }, search: '%E0%A4%A' });
    expect(Object.keys(state.values)).toEqual([]);
  });
});

describe('value lists', () => {
  it('escapes commas and drops empty entries', () => {
    expect(splitValues(joinValues(['a,b', 'c']))).toEqual(['a,b', 'c']);
    expect(splitValues(',a,, b ,')).toEqual(['a', 'b']);
    expect(splitValues('')).toEqual([]);
  });
});
