import { camelCase, type Item } from '../data/source';
import { normalizeText, toValues } from '../engine/normalize';

/** Falsy for designers: missing, empty, `false`, `0`, an empty list, or the text "false". */
export function isTruthy(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : !!value && normalizeText(value) !== 'false';
}

/**
 * Compiles `featured`, `!sold`, `category=shoes|bags`, `id!=current`. Comma-separated parts must
 * all hold; `|` separates alternatives. For lists, one matching value is enough.
 */
export function parseCondition(spec: string): (item: Item) => boolean {
  const tests = spec
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part): ((item: Item) => boolean) => {
      const match = /^(.*?)(!?=)(.*)$/.exec(part);
      if (!match) {
        const negated = part.startsWith('!');
        const field = camelCase(negated ? part.slice(1) : part);
        return (item) => isTruthy(item[field]) !== negated;
      }
      const field = camelCase(match[1] ?? '');
      const wanted = new Set((match[3] ?? '').split('|').map(normalizeText));
      return (item) => {
        const values = toValues(item[field], 'text').map(normalizeText);
        const found = values.length ? values.some((v) => wanted.has(v)) : wanted.has('');
        return found === (match[2] === '=');
      };
    });
  return (item) => tests.every((test) => test(item));
}
