import type { Item } from '../data/source';
import type { Fields } from './fields';
import { normalizeText } from './normalize';

const URL_LIKE = /^(https?:)?\//i;

/** One normalised text per item. Values are joined by a newline so a word cannot span two. */
export function buildHaystacks(
  fields: Fields,
  searchFields: readonly string[],
): Map<string, string> {
  const all = !searchFields.length || searchFields.includes('*');
  return new Map(
    fields.items.map((item) => {
      const names = all ? Object.keys(item).filter((name) => name !== 'id') : searchFields;
      const texts: string[] = [];
      for (const name of names) {
        for (const value of fields.values(item, name)) {
          // Searching every field must not match image and page URLs.
          if (!all || (typeof value === 'string' && !URL_LIKE.test(value))) {
            texts.push(normalizeText(value));
          }
        }
      }
      return [item.id, texts.join('\n')];
    }),
  );
}

/** Every word must appear somewhere (substring match). `null` for an empty query. */
export function createSearchTest(
  query: string,
  haystacks: () => Map<string, string>,
): ((item: Item) => boolean) | null {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const texts = haystacks();
  return (item) => {
    const text = texts.get(item.id) ?? '';
    return words.every((word) => text.includes(word));
  };
}
