/** Filtering, searching, sorting and facet counting. Pure: no DOM access. */
import type { Item } from '../data/source';
import { matchItems } from './facets';
import { createFields, memo } from './fields';
import { buildConditions, buildIndex, optionTest, type FilterContext } from './filter';
import { buildHaystacks } from './search';
import { normalizeSort, sortItems } from './sort';
import { valueKey } from './normalize';
import type { Engine, EngineOptions } from './types';

export function createEngine(items: readonly Item[], options: EngineOptions = {}): Engine {
  const { filters = [], searchFields = [], types = {}, locale } = options;
  const fields = createFields(items, types);
  const haystacks = memo<null, Map<string, string>>(() => buildHaystacks(fields, searchFields));
  // Sorting the full set once per spec keeps filter changes cheap: filtering preserves order.
  const sorted = memo((spec: string) => sortItems(fields, spec, locale));

  const ctx: FilterContext = {
    fields,
    filters,
    types,
    index: memo((field: string) => buildIndex(fields, field, types[field])),
    haystacks: () => haystacks(null),
  };
  // Build the indexes up front so the first interaction is as fast as the next ones.
  for (const def of filters) if (def.op === 'eq') ctx.index(def.field);

  return {
    query(state) {
      const ordered = sorted(normalizeSort(state.sort));
      const { results, base } = matchItems(ordered, buildConditions(ctx, state));
      return {
        results,
        count(filterKey, value) {
          const def = filters.find((f) => f.key === filterKey);
          if (!def) return 0;
          const test = optionTest(ctx, def, value);
          return base(filterKey).reduce((n, item) => (test(item) ? n + 1 : n), 0);
        },
      };
    },

    extent(field) {
      let min = Infinity;
      let max = -Infinity;
      for (const values of fields.comparables(field).values()) {
        for (const value of values) {
          if (typeof value !== 'number') return null;
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
      return min <= max ? [min, max] : null;
    },

    distinct(field) {
      const seen = new Map<string, string>();
      for (const item of items) {
        for (const value of fields.values(item, field)) {
          const key = valueKey(value, types[field] ?? 'text');
          if (!seen.has(key)) seen.set(key, String(value).trim());
        }
      }
      return [...seen.values()].sort(new Intl.Collator(locale, { numeric: true }).compare);
    },

    typeOf: fields.typeOf,
  };
}
