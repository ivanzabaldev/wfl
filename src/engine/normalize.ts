import { coerce, splitList } from '../data/parse';
import type { FieldType, Item } from '../data/source';
import type { RangeValue } from './types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DAY_MS = 86_400_000;

/** Lower-case, trimmed, without diacritics: "  Café " -> "cafe". */
export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Field value as a flat array without empty entries. Commas split only `list` fields. */
export function toValues(value: unknown, type: FieldType): unknown[] {
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined && v !== '');
  if (value === null || value === undefined) return [];
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    return type === 'list' ? splitList(value) : [value];
  }
  return [value];
}

/** Canonical key used to compare values for equality: `10` = `10.0`, `yes` = `true`. */
export function valueKey(value: unknown, type: FieldType): string {
  if (type === 'number' || type === 'date' || type === 'boolean') {
    const typed = typeof value === 'string' ? coerce(value, type) : value;
    if (typed !== undefined) return String(typed);
  }
  return normalizeText(value);
}

/** A value that can be ordered: a number for numeric fields, normalised text otherwise. */
export function toComparable(value: unknown, type: FieldType): number | string | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (type === 'number' || type === 'date' || type === 'boolean') {
    const typed = coerce(String(value), type);
    return typed === undefined ? null : Number(typed);
  }
  return normalizeText(value) || null;
}

/**
 * Infers a type from the data. Used only for sorting and range comparisons: `number` when every
 * non-empty value is a plain number, `date` when every one is an ISO date, otherwise text.
 */
export function inferType(items: readonly Item[], field: string): FieldType {
  let type: FieldType | null = null;
  for (const item of items) {
    const value = item[field];
    if (Array.isArray(value)) return 'list';
    for (const v of toValues(value, 'text')) {
      const next: FieldType =
        typeof v === 'boolean'
          ? 'boolean'
          : typeof v === 'number' || Number.isFinite(Number(v))
            ? 'number'
            : typeof v === 'string' && ISO_DATE.test(v.trim())
              ? 'date'
              : 'text';
      if (next === 'text' || (type && type !== next)) return 'text';
      type = next;
    }
  }
  return type ?? 'text';
}

/**
 * Parses `10-200`, `10-`, `-200`, or the `..` form for dates and negative numbers
 * (`2026-01-01..2026-02-01`, `-10..5`). Returns `null` when there is no usable bound.
 */
export function parseRange(text: string): RangeValue | null {
  const value = text.trim();
  const match = value.includes('..')
    ? /^(.*?)\.\.(.*)$/.exec(value)
    : /^(\d+(?:\.\d+)?)?\s*-\s*(\d+(?:\.\d+)?)?$/.exec(value);
  const min = match?.[1]?.trim();
  const max = match?.[2]?.trim();
  if (!min && !max) return null;
  return { ...(min ? { min } : {}), ...(max ? { max } : {}) };
}

/** Inverse of `parseRange`. */
export function formatRange({ min = '', max = '' }: RangeValue): string {
  const plain = (v: string) => !v || /^\d+(\.\d+)?$/.test(v);
  return min + (plain(min) && plain(max) ? '-' : '..') + max;
}

/** Comparable bound. A date-only upper bound includes the whole day. */
export function toBound(
  text: string | undefined,
  type: FieldType,
  upper = false,
): number | string | null {
  if (!text?.trim()) return null;
  const bound = toComparable(text, type);
  const wholeDay = upper && type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text.trim());
  return wholeDay && typeof bound === 'number' ? bound + DAY_MS - 1 : bound;
}

/** `true` when `value` is within the inclusive bounds. Mixed types never match. */
export function inBounds(
  value: number | string,
  min: number | string | null,
  max: number | string | null,
): boolean {
  if (min !== null && (typeof min !== typeof value || value < min)) return false;
  return max === null || (typeof max === typeof value && value <= max);
}
