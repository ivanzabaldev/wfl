/** One CMS item. `id` is always the value of the key field (`wfl-key`, default `id`). */
export interface Item {
  id: string;
  [field: string]: unknown;
}

/** Anything that can produce the full item list (feed pages today, a JSON endpoint later). */
export interface DataSource {
  load(signal?: AbortSignal): Promise<Item[]>;
}

/**
 * Field types for coercion.
 * - `text` (default): string as-is
 * - `number`: finite number, empty or invalid values are omitted
 * - `date`: Unix timestamp in milliseconds, empty or invalid values are omitted
 * - `list`: string[] from a comma-separated value (and/or `wfl-ref` spans)
 * - `boolean`: `true` for "true", "1", "yes", "on"; `false` otherwise
 */
export type FieldType = 'text' | 'number' | 'date' | 'list' | 'boolean';

export type TypeHints = Record<string, FieldType>;

const FIELD_TYPES: readonly FieldType[] = ['text', 'number', 'date', 'list', 'boolean'];

/** Parses `wfl-types="price:number,date:date,tags:list"`. Unknown types are ignored. */
export function parseTypeHints(attr: string | null | undefined): TypeHints {
  const hints: TypeHints = {};
  if (!attr) return hints;
  for (const pair of attr.split(',')) {
    const [rawField, rawType] = pair.split(':');
    const field = rawField?.trim();
    const type = rawType?.trim().toLowerCase() as FieldType | undefined;
    if (field && type && FIELD_TYPES.includes(type)) hints[field] = type;
  }
  return hints;
}
