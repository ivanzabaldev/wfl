import type { FieldType, Item } from '../data/source';

export type FilterOp = 'eq' | 'contains' | 'gte' | 'lte' | 'range';
export type MatchMode = 'any' | 'all';

/** One filter declared in the markup. State refers to it by `key`. */
export interface FilterDef {
  /** The field name, or `field:gte` / `field:lte` so "from" and "to" controls can coexist. */
  key: string;
  field: string;
  op: FilterOp;
  /** How several selected values combine within this filter. */
  match: MatchMode;
}

/** Inclusive bounds as typed by the user. A missing bound is open. */
export interface RangeValue {
  min?: string;
  max?: string;
}

/** Everything the user can change. Serialisable (this is what goes to the URL). */
export interface FilterState {
  /** Selected values by filter key. */
  values: Record<string, string[]>;
  /** Min/max ranges by field. */
  ranges: Record<string, RangeValue>;
  search: string;
  /** `field:asc|desc`, comma-separated for several keys. Empty keeps the feed order. */
  sort: string;
  /** 1-based. In `more` and `infinite` modes: the number of batches shown. */
  page: number;
}

export interface EngineOptions {
  filters?: readonly FilterDef[];
  /** Fields covered by the text search. Empty or `*` means every text and list field. */
  searchFields?: readonly string[];
  /** Explicit field types (`wfl-types`, `wfl-type`). Other fields are inferred from the data. */
  types?: Readonly<Record<string, FieldType>>;
  /** BCP 47 locale for sorting text. */
  locale?: string | undefined;
}

export interface QueryResult {
  /** Matching items, sorted. Pagination is applied by the caller. */
  results: Item[];
  /** Facet count of one option (see `facets.ts`). */
  count(filterKey: string, value: string): number;
}

export interface Engine {
  query(state: FilterState): QueryResult;
  /** Smallest and largest number (or timestamp) of a field, or `null`. */
  extent(field: string): [number, number] | null;
  /** Distinct non-empty values of a field, first spelling wins, sorted for display. */
  distinct(field: string): string[];
  /** Explicit or inferred type of a field. */
  typeOf(field: string): FieldType;
}

export function emptyState(): FilterState {
  return { values: {}, ranges: {}, search: '', sort: '', page: 1 };
}
