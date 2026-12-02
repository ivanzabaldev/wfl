/** Merges the items of several sources (feeds or Collection Lists) into one list. */
import type { Item } from './source';

export interface Combined {
  items: Item[];
  /** Index of the source each item came from. */
  sourceOf: Map<string, number>;
  /** Final id of an item of `source` whose own id is `id`. */
  idFor(source: number, id: string): string;
}

/**
 * Keeps the order of the sources and of the items in each. Ids only have to be unique within
 * one source: when an id is already taken by an earlier source it becomes `id~2`, `id~3`, …
 * (the number starts at the source's position, counted from 1).
 */
export function combine(lists: readonly (readonly Item[])[]): Combined {
  const items: Item[] = [];
  const sourceOf = new Map<string, number>();
  const renamed = lists.map(() => new Map<string, string>());
  lists.forEach((list, source) => {
    for (const item of list) {
      let id = item.id;
      for (let n = 1; sourceOf.has(id); n++) {
        id = `${item.id}~${source + n}`;
      }
      if (id !== item.id) renamed[source]?.set(item.id, id);
      sourceOf.set(id, source);
      items.push(id === item.id ? item : { ...item, id });
    }
  });
  return {
    items,
    sourceOf,
    idFor(source, id) {
      const known = renamed[source]?.get(id);
      if (known) return known;
      // An item missing from the data (for example removed since): keep later sources apart.
      return sourceOf.get(id) === source || source === 0 ? id : `${id}~${source + 1}`;
    },
  };
}
