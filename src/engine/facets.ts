import type { Item } from '../data/source';
import type { Condition } from './filter';

export interface Matches {
  results: Item[];
  /** Items a filter's options are counted over. */
  base(filterKey: string): readonly Item[];
}

/**
 * Filters the items and collects the facet bases in a single pass, by counting failed conditions:
 * - none failed: the item is a result and belongs to every base;
 * - exactly one failed, and it is an `any` filter's own selection: it belongs to that base only;
 * - otherwise it belongs to none.
 *
 * So an `any` option is counted as if it replaced the filter's current selection, while for
 * `all` filters (whose base is the results) it is counted as if added to the selection.
 */
export function matchItems(items: readonly Item[], conditions: readonly Condition[]): Matches {
  const results: Item[] = [];
  const bases = new Map<string, Item[]>();
  for (const { facet } of conditions) if (facet !== null) bases.set(facet, []);

  for (const item of items) {
    let failed: Condition | null = null;
    let failures = 0;
    for (const condition of conditions) {
      if (condition.test(item)) continue;
      failed = condition;
      if (++failures > 1) break;
    }
    if (failures === 0) {
      results.push(item);
      for (const base of bases.values()) base.push(item);
    } else if (failures === 1 && failed && failed.facet !== null) {
      bases.get(failed.facet)?.push(item);
    }
  }

  return { results, base: (key) => bases.get(key) ?? results };
}
