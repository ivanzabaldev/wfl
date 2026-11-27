import type { FieldType, Item, TypeHints } from './source';

export interface ParseOptions {
  /** Field used as the item key (`wfl-key`). Default `id`. */
  key?: string;
  /** Type hints from `wfl-types`. Fields without a hint stay strings. */
  types?: TypeHints;
}

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);

/** `data-main-image` → `mainImage` (same rule as `HTMLElement.dataset`). */
export function toFieldName(attrName: string): string {
  return attrName.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function splitList(raw: string): string[] {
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
      const n = Number(value.replace(/[\s,]/g, ''));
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

/** Reads one `[wfl-item]` element. Returns `null` when the key field is missing or empty. */
export function parseItem(el: Element, options: ParseOptions = {}): Item | null {
  const key = options.key ?? 'id';
  const types = options.types ?? {};
  const raw: Record<string, string> = {};

  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith('data-') && attr.name.length > 5) {
      raw[toFieldName(attr.name)] = attr.value;
    }
  }

  const id = raw[key]?.trim();
  if (!id) return null;

  const item: Item = { id };
  for (const [field, value] of Object.entries(raw)) {
    if (field === 'id') continue;
    const coerced = coerce(value, types[field]);
    if (coerced !== undefined) item[field] = coerced;
  }

  // Multi-reference values from nested lists: <span wfl-ref="tags" data-value="sale"></span>
  for (const ref of Array.from(el.querySelectorAll('[wfl-ref]'))) {
    const field = ref.getAttribute('wfl-ref')?.trim();
    const value = (ref.getAttribute('data-value') ?? ref.textContent ?? '').trim();
    if (!field || !value) continue;
    const current = item[field];
    const list = Array.isArray(current)
      ? (current as string[])
      : typeof current === 'string' && current
        ? splitList(current)
        : [];
    if (!list.includes(value)) list.push(value);
    item[field] = list;
  }

  return item;
}

/** Parses every `[wfl-item]` under `root`, in document order. Items without a key are skipped. */
export function parseItems(root: ParentNode, options: ParseOptions = {}): Item[] {
  const items: Item[] = [];
  for (const el of Array.from(root.querySelectorAll('[wfl-item]'))) {
    const item = parseItem(el, options);
    if (item) items.push(item);
  }
  return items;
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
