import type { FieldType, Item } from '../data/source';
import { inferType, normalizeText, toComparable, toValues } from './normalize';

/** Per-field derived data, computed once per item set and only when needed. */
export interface Fields {
  readonly items: readonly Item[];
  typeOf(field: string): FieldType;
  /** Flat field values of one item. */
  values(item: Item, field: string): unknown[];
  /** Normalised texts by item id (for `contains`). */
  texts(field: string): Map<string, string[]>;
  /** Orderable values by item id (for ranges and sorting). */
  comparables(field: string): Map<string, Array<number | string>>;
}

export function memo<K, V>(compute: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key) => {
    let value = cache.get(key);
    if (value === undefined) {
      value = compute(key);
      cache.set(key, value);
    }
    return value;
  };
}

export function createFields(
  items: readonly Item[],
  types: Readonly<Record<string, FieldType>>,
): Fields {
  const typeOf = memo((field: string) => types[field] ?? inferType(items, field));
  // Equality must not depend on inference: only explicit types split or convert values here.
  const values = (item: Item, field: string) => toValues(item[field], types[field] ?? 'text');

  return {
    items,
    typeOf,
    values,
    texts: memo(
      (field: string) =>
        new Map(items.map((item) => [item.id, values(item, field).map(normalizeText)])),
    ),
    comparables: memo((field: string) => {
      const type = typeOf(field);
      return new Map(
        items.map((item) => [
          item.id,
          values(item, field)
            .map((v) => toComparable(v, type))
            .filter((v): v is number | string => v !== null),
        ]),
      );
    }),
  };
}
