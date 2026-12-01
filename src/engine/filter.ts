import type { FieldType, Item } from '../data/source';
import type { Fields } from './fields';
import { inBounds, normalizeText, parseRange, toBound, valueKey } from './normalize';
import { createSearchTest } from './search';
import type { FilterDef, FilterState } from './types';

export type Test = (item: Item) => boolean;

/** `value -> ids` of one filter (only `eq` filters need it). */
export type ValueIndex = Map<string, Set<string>>;

export interface FilterContext {
  fields: Fields;
  filters: readonly FilterDef[];
  types: Readonly<Record<string, FieldType>>;
  index(field: string): ValueIndex;
  haystacks(): Map<string, string>;
}

/** One active condition. `facet` is set when the filter's own facet counts must ignore it. */
export interface Condition {
  facet: string | null;
  test: Test;
}

export function buildIndex(fields: Fields, field: string, type: FieldType = 'text'): ValueIndex {
  const index: ValueIndex = new Map();
  for (const item of fields.items) {
    for (const value of fields.values(item, field)) {
      const key = valueKey(value, type);
      const ids = index.get(key);
      if (ids) ids.add(item.id);
      else index.set(key, new Set([item.id]));
    }
  }
  return index;
}

const never: Test = () => false;

function rangeTest(
  ctx: FilterContext,
  field: string,
  min: number | string | null,
  max: number | string | null,
): Test {
  const comparables = ctx.fields.comparables(field);
  return (item) => comparables.get(item.id)?.some((v) => inBounds(v, min, max)) ?? false;
}

/** Test for one option of a filter. */
export function optionTest(ctx: FilterContext, def: FilterDef, value: string): Test {
  const { field, op } = def;
  if (op === 'eq') {
    const ids = ctx.index(field).get(valueKey(value, ctx.types[field] ?? 'text'));
    return ids ? (item) => ids.has(item.id) : never;
  }
  if (op === 'contains') {
    const needle = normalizeText(value);
    const texts = ctx.fields.texts(field);
    return (item) => texts.get(item.id)?.some((text) => text.includes(needle)) ?? false;
  }
  const range = op === 'range' ? parseRange(value) : op === 'gte' ? { min: value } : { max: value };
  const type = ctx.fields.typeOf(field);
  const min = toBound(range?.min, type);
  const max = toBound(range?.max, type, true);
  return min === null && max === null ? never : rangeTest(ctx, field, min, max);
}

/** Turns the state into conditions. All of them must hold (fields combine with AND). */
export function buildConditions(ctx: FilterContext, state: FilterState): Condition[] {
  const conditions: Condition[] = [];

  for (const def of ctx.filters) {
    const selected = state.values[def.key];
    if (!selected?.length) continue;
    const tests = selected.map((value) => optionTest(ctx, def, value));
    const any = def.match === 'any';
    conditions.push({
      facet: any ? def.key : null,
      test: any ? (item) => tests.some((t) => t(item)) : (item) => tests.every((t) => t(item)),
    });
  }

  for (const [field, range] of Object.entries(state.ranges)) {
    const type = ctx.fields.typeOf(field);
    const min = toBound(range.min, type);
    const max = toBound(range.max, type, true);
    // An unreadable bound (e.g. from a hand-edited URL) is ignored rather than hiding everything.
    if (min === null && max === null) continue;
    conditions.push({ facet: null, test: rangeTest(ctx, field, min, max) });
  }

  const search = createSearchTest(state.search, ctx.haystacks);
  if (search) conditions.push({ facet: null, test: search });
  return conditions;
}
