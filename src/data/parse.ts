import { camelCase, type FieldType, type Item, type RawItem, type TypeHints } from './source';

/** A non-empty `number` or `date` value that could not be parsed; the field is omitted. */
export interface ParseWarning {
  itemId: string;
  field: string;
  type: FieldType;
  /** The raw attribute value. */
  value: string;
}

export interface ParseOptions {
  /** Field used as the item key (`wfl-key`). Default `id`. */
  key?: string;
  /** Type hints from `wfl-types`. Fields without a hint stay strings. */
  types?: TypeHints;
  /** Called for each value that fails to parse. Debug mode will log these (milestone 8). */
  onWarning?: (warning: ParseWarning) => void;
}

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);

/** `data-main-image` → `mainImage` (same rule as `HTMLElement.dataset`). */
export function toFieldName(attrName: string): string {
  return camelCase(attrName.slice(5));
}

export function splitList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Coerces a raw attribute value. Returns `undefined` when the value should be omitted. */
export function coerce(raw: string, type: FieldType = 'text'): unknown {
  const value = raw.trim();
  switch (type) {
    case 'number': {
      if (!value) return undefined;
      // Strict on purpose: stripping commas would silently turn "49,90" into 4990.
      const n = Number(value);
      return Number.isFinite(n) ? n : undefined;
    }
    case 'date': {
      if (!value) return undefined;
      const t = Date.parse(value);
      return Number.isNaN(t) ? undefined : t;
    }
    case 'list':
      return splitList(value);
    case 'boolean':
      return TRUE_VALUES.has(value.toLowerCase());
    default:
      return raw;
  }
}

/**
 * Reads the `data-*` attributes of `el` as raw strings, and `wfl-ref` spans under `refRoot`
 * (multi-reference values from nested lists) as arrays.
 */
export function readRawItem(el: Element, refRoot: Element = el): RawItem {
  const raw: RawItem = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith('data-') && attr.name.length > 5) {
      raw[toFieldName(attr.name)] = attr.value;
    }
  }

  // <span wfl-ref="tags" data-value="sale"></span>
  for (const ref of Array.from(refRoot.querySelectorAll('[wfl-ref]'))) {
    const field = camelCase(ref.getAttribute('wfl-ref') ?? '');
    const value = (ref.getAttribute('data-value') ?? ref.textContent ?? '').trim();
    if (!field || !value) continue;
    const current = raw[field];
    const list = Array.isArray(current)
      ? (current as string[])
      : typeof current === 'string'
        ? splitList(current)
        : [];
    if (!list.includes(value)) list.push(value);
    raw[field] = list;
  }
  return raw;
}

/** Applies the key field and type hints. Returns `null` when the key is missing or empty. */
export function toItem(raw: RawItem, options: ParseOptions = {}): Item | null {
  const key = options.key ?? 'id';
  const types = options.types ?? {};
  const rawKey = raw[key];
  const id = typeof rawKey === 'string' || typeof rawKey === 'number' ? String(rawKey).trim() : '';
  if (!id) return null;

  const item: Item = { id };
  for (const [field, value] of Object.entries(raw)) {
    if (field === 'id') continue;
    if (typeof value !== 'string') {
      item[field] = Array.isArray(value) ? [...(value as unknown[])] : value;
      continue;
    }
    const type = types[field];
    const coerced = coerce(value, type);
    if (coerced !== undefined) item[field] = coerced;
    else if (type && value.trim()) options.onWarning?.({ itemId: id, field, type, value });
  }
  return item;
}

/** Converts raw items, skipping those without a key and duplicate ids. Keeps order. */
export function toItems(raws: readonly RawItem[], options: ParseOptions = {}): Item[] {
  const items: Item[] = [];
  for (const raw of raws) {
    const item = toItem(raw, options);
    if (item) items.push(item);
  }
  return dedupeById(items);
}

/** Reads every `[wfl-item]` under `root`, in document order. */
export function readRawItems(root: ParentNode): RawItem[] {
  return Array.from(root.querySelectorAll('[wfl-item]')).map((el) => readRawItem(el));
}

/** Keeps the first occurrence of each id, preserving order. */
export function dedupeById(items: readonly Item[]): Item[] {
  const seen = new Set<string>();
  const out: Item[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
