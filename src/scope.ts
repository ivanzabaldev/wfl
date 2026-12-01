/** Decides which list instance an element on the page belongs to. */
import { findAll, optionalName } from './utils/dom';

const OWNER_ATTRS = ['wfl-for', 'wfl-filters', 'wfl-list'];

export interface Scope {
  readonly name: string;
  /** Elements of this instance anywhere on the page, except inside its cards. */
  all(selector: string): HTMLElement[];
}

/**
 * Owner of an element: the nearest non-empty `wfl-for`, `wfl-filters` or `wfl-list` on it or its
 * ancestors. Without one, the element belongs to the only list on the page (`solo`). This lets
 * designers place controls, counters and buttons anywhere, also several copies of them
 * (e.g. a desktop sidebar and a mobile drawer).
 */
export function ownerOf(el: Element): string | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    for (const name of OWNER_ATTRS) {
      const value = optionalName(node, name);
      if (value) return value;
    }
  }
  return null;
}

export function createScope(
  name: string,
  solo: boolean,
  isInCard: (el: Element) => boolean,
): Scope {
  return {
    name,
    all: (selector) =>
      findAll(document, selector).filter((el) => {
        const owner = ownerOf(el);
        return (owner === null ? solo : owner === name) && !isInCard(el);
      }),
  };
}
