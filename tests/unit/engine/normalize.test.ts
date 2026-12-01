import { describe, expect, it } from 'vitest';
import {
  formatRange,
  inferType,
  normalizeText,
  parseRange,
  toBound,
  toValues,
  valueKey,
} from '../../../src/engine/normalize';

describe('normalizeText', () => {
  it('lower-cases, trims and strips diacritics', () => {
    expect(normalizeText('  Crème BRÛLÉE ')).toBe('creme brulee');
    expect(normalizeText(undefined)).toBe('');
  });
});

describe('toValues', () => {
  it('splits commas only for list fields', () => {
    expect(toValues('Smith, John', 'text')).toEqual(['Smith, John']);
    expect(toValues('a, b', 'list')).toEqual(['a', 'b']);
  });

  it('drops empty values but keeps 0 and false', () => {
    expect(toValues('  ', 'text')).toEqual([]);
    expect(toValues(undefined, 'text')).toEqual([]);
    expect(toValues(['a', '', null], 'list')).toEqual(['a']);
    expect(toValues(0, 'number')).toEqual([0]);
    expect(toValues(false, 'boolean')).toEqual([false]);
  });
});

describe('valueKey', () => {
  it('compares typed values by value', () => {
    expect(valueKey('10.0', 'number')).toBe(valueKey(10, 'number'));
    expect(valueKey('yes', 'boolean')).toBe(valueKey(true, 'boolean'));
    expect(valueKey('2026-01-01', 'date')).toBe(valueKey(Date.parse('2026-01-01'), 'date'));
    expect(valueKey('Café', 'text')).toBe('cafe');
  });
});

describe('inferType', () => {
  const infer = (...values: unknown[]) =>
    inferType(
      values.map((v, i) => ({ id: String(i), v })),
      'v',
    );

  it('requires every non-empty value to agree', () => {
    expect(infer('1', '', '2.5', undefined)).toBe('number');
    expect(infer('1', 'two')).toBe('text');
    expect(infer('2026-01-01', '2026-01-02T10:00:00Z')).toBe('date');
    expect(infer('2026-01-01', '7')).toBe('text');
    expect(infer('build 42')).toBe('text');
    expect(infer(['a'])).toBe('list');
    expect(infer(true, false)).toBe('boolean');
    expect(infer()).toBe('text');
  });
});

describe('ranges', () => {
  it.each([
    ['10-200', { min: '10', max: '200' }],
    ['10-', { min: '10' }],
    ['-200', { max: '200' }],
    ['0.5 - 1.5', { min: '0.5', max: '1.5' }],
    ['2026-01-01..2026-02-01', { min: '2026-01-01', max: '2026-02-01' }],
    ['-10..5', { min: '-10', max: '5' }],
    ['..5', { max: '5' }],
  ])('parses %j', (text, expected) => {
    expect(parseRange(text)).toEqual(expected);
  });

  it.each(['', '-', '..', 'abc', '2026-01-01'])('rejects %j', (text) => {
    expect(parseRange(text)).toBeNull();
  });

  it.each([
    { min: '1', max: '2' },
    { min: '1' },
    { max: '2' },
    { min: '-5', max: '2' },
    { min: '2026-01-01' },
    { max: '2026-01-01' },
  ])('round-trips %j', (range) => {
    expect(parseRange(formatRange(range))).toEqual(range);
  });

  it('includes the whole day for a date-only upper bound', () => {
    const start = Date.parse('2026-01-31');
    expect(toBound('2026-01-31', 'date')).toBe(start);
    expect(toBound('2026-01-31', 'date', true)).toBe(start + 86_399_999);
  });
});
