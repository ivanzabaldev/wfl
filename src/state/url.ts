/** State <-> query string (library-spec §7). Pure: takes and returns strings. */
import { positiveInt } from '../config';
import { formatRange, parseRange } from '../engine/normalize';
import { normalizeSort } from '../engine/sort';
import type { FilterState } from '../engine/types';

export interface UrlSchema {
  /** Instance name when the page has several lists, otherwise empty. */
  prefix: string;
  /** Filter keys in use. */
  filters: readonly string[];
  /** Fields with a min/max range. */
  ranges: readonly string[];
}

const RESERVED = ['q', 'sort', 'page', 'wfl-debug'];

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text; // malformed percent-encoding
  }
}

/** Encodes a value but keeps `,` and `:` readable. */
function encode(text: string): string {
  return encodeURIComponent(text).replace(/%2C/g, ',').replace(/%3A/g, ':');
}

function paramNames(schema: UrlSchema) {
  const name = (base: string) => (schema.prefix ? `${schema.prefix}.${base}` : base);
  // A field called "page" or "sort" must not collide with our own parameters.
  const field = (key: string) => name(RESERVED.includes(key) ? `f:${key}` : key);
  return {
    filter: field,
    range: (key: string) => (schema.filters.includes(key) ? `${field(key)}:range` : field(key)),
    search: name('q'),
    sort: name('sort'),
    page: name('page'),
  };
}

function pairsOf(search: string): Array<{ name: string; value: string; raw: string }> {
  return search
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .map((raw) => {
      const at = raw.indexOf('=');
      return {
        name: decode(at < 0 ? raw : raw.slice(0, at)),
        value: decode(at < 0 ? '' : raw.slice(at + 1)),
        raw,
      };
    });
}

/** Joins values with commas; commas inside a value are escaped with a backslash. */
export function joinValues(values: readonly string[]): string {
  return values.map((v) => v.replace(/[\\,]/g, '\\$&')).join(',');
}

export function splitValues(text: string): string[] {
  return (text.match(/(?:\\.|[^,\\])+/g) ?? [])
    .map((v) => v.replace(/\\(.)/g, '$1').trim())
    .filter(Boolean);
}

/** Reads the state from a query string. Parameters that are absent keep their default. */
export function readUrlState(
  search: string,
  schema: UrlSchema,
  defaults: FilterState,
): FilterState {
  const names = paramNames(schema);
  const params = new Map(pairsOf(search).map(({ name, value }) => [name, value]));
  const state: FilterState = {
    ...defaults,
    values: { ...defaults.values },
    ranges: { ...defaults.ranges },
    page: 1,
  };

  for (const key of schema.filters) {
    const value = params.get(names.filter(key));
    if (value !== undefined) state.values[key] = splitValues(value);
  }
  for (const field of schema.ranges) {
    const value = params.get(names.range(field));
    if (value !== undefined) state.ranges[field] = parseRange(value) ?? {};
  }
  state.search = params.get(names.search) ?? defaults.search;
  const sort = params.get(names.sort);
  if (sort !== undefined) state.sort = normalizeSort(sort);
  state.page = positiveInt(params.get(names.page) ?? '') ?? 1;
  return state;
}

/**
 * Returns the query string (with `?`, or empty) for the state. Only values that differ from the
 * defaults are written; parameters that are not ours (`utm_*`, other lists) are kept as they are.
 */
export function buildSearch(
  search: string,
  schema: UrlSchema,
  state: FilterState,
  defaults: FilterState,
): string {
  const names = paramNames(schema);
  const own = new Map<string, string | null>();
  const put = (name: string, value: string, fallback: string) =>
    own.set(name, value === fallback ? null : value);

  for (const key of schema.filters) {
    const text = (s: FilterState) => joinValues(s.values[key] ?? []);
    put(names.filter(key), text(state), text(defaults));
  }
  for (const field of schema.ranges) {
    const text = (s: FilterState) => {
      const range = s.ranges[field];
      return range?.min || range?.max ? formatRange(range) : '';
    };
    put(names.range(field), text(state), text(defaults));
  }
  put(names.search, state.search.trim(), defaults.search.trim());
  put(names.sort, state.sort, defaults.sort);
  put(names.page, String(state.page), '1');

  const parts = pairsOf(search)
    .filter(({ name }) => !own.has(name))
    .map(({ raw }) => raw);
  for (const [name, value] of own) {
    if (value !== null) parts.push(`${encode(name)}=${encode(value)}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}
