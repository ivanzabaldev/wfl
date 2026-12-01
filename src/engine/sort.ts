import { camelCase, type Item } from '../data/source';
import type { Fields } from './fields';

export interface SortKey {
  field: string;
  dir: 'asc' | 'desc';
}

/** Parses `price:asc` or `featured:desc,date:desc`. Invalid parts are ignored. */
export function parseSort(spec: string | null | undefined): SortKey[] {
  const keys: SortKey[] = [];
  for (const part of (spec ?? '').split(',')) {
    const [name = '', rawDir = 'asc'] = part.split(':');
    const field = camelCase(name);
    const dir = rawDir.trim().toLowerCase();
    if (field && (dir === 'asc' || dir === 'desc')) keys.push({ field, dir });
  }
  return keys;
}

/** Canonical form of a sort spec, e.g. ` Price ` -> `Price:asc`. Empty when nothing is valid. */
export function normalizeSort(spec: string | null | undefined): string {
  return parseSort(spec)
    .map(({ field, dir }) => `${field}:${dir}`)
    .join(',');
}

/** Stable sort. Items without a value go last in both directions; ties keep the feed order. */
export function sortItems(fields: Fields, spec: string, locale?: string): Item[] {
  const keys = parseSort(spec);
  const items = [...fields.items];
  if (!keys.length) return items;

  const collator = new Intl.Collator(locale, { numeric: true });
  const columns = keys.map(({ field, dir }) => {
    const values = fields.comparables(field);
    return { sign: dir === 'desc' ? -1 : 1, get: (item: Item) => values.get(item.id)?.[0] };
  });

  return items.sort((a, b) => {
    for (const { sign, get } of columns) {
      const x = get(a);
      const y = get(b);
      if (x === y) continue;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      const order =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : collator.compare(String(x), String(y));
      if (order) return order * sign;
    }
    return 0;
  });
}
