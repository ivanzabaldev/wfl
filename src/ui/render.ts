/** Finds the cards and the template of a list, and keeps the DOM in step with the results. */
import { readRawItem } from '../data/parse';
import { camelCase, type Item, type RawItem, type TypeHints } from '../data/source';
import { attr, findAll } from '../utils/dom';
import { collectRepeaters, fillCard, type BindContext } from './bind';

export interface RenderResult {
  added: HTMLElement[];
  removed: HTMLElement[];
}

export interface Renderer {
  readonly container: HTMLElement;
  /** Number of cards rendered by Webflow. */
  readonly initialCount: number;
  /** Fields used by `wfl-field` in the template (for debug warnings). */
  readonly templateFields: string[];
  /** Server-rendered cards without a key attribute. They cannot be matched with feed items. */
  readonly unkeyed: number;
  isInCard(el: Element): boolean;
  /** Items described by the cards themselves, for lists without a feed. */
  readPageItems(): RawItem[];
  /** Replaces the item set: refreshes changed cards and forgets removed ones. */
  setItems(items: readonly Item[], types: TypeHints): void;
  render(visible: readonly Item[]): RenderResult;
  lastCard(): HTMLElement | null;
  firstCard(): HTMLElement | null;
}

export interface RendererOptions {
  list: HTMLElement;
  name: string;
  key: string;
  locale: string | undefined;
  /** `false`: the cards on the page are the items. */
  hasFeed: boolean;
}

function findTemplate(list: HTMLElement, name: string): HTMLElement | null {
  const explicit =
    list.querySelector<HTMLElement>('[wfl-template]') ??
    findAll(document, '[wfl-template]').find((el) => attr(el, 'wfl-template') === name);
  if (explicit) {
    // The attribute may sit on an element inside the Collection Item.
    const item = explicit.closest<HTMLElement>('.w-dyn-item');
    return item && item !== list && list.contains(item) ? item : explicit;
  }
  return (
    list.querySelector<HTMLElement>('.w-dyn-item') ?? list.querySelector<HTMLElement>('[data-id]')
  );
}

export function createRenderer(options: RendererOptions): Renderer {
  const { list, name, key, locale } = options;
  const keyAttr = `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  const keyed = (card: Element): Element | null => {
    for (const selector of [`[${keyAttr}]`, '[data-id]']) {
      if (card.matches(selector)) return card;
      const inside = card.querySelector(selector);
      if (inside) return inside;
    }
    return null;
  };
  const idOf = (card: Element): string => {
    const el = keyed(card);
    return el ? attr(el, keyAttr) || attr(el, 'data-id') : '';
  };

  const source = options.hasFeed
    ? findTemplate(list, name)
    : list.querySelector<HTMLElement>('.w-dyn-item, [data-id]');
  const explicitContainer = findAll(list, '[wfl-items]')[0];
  const container =
    explicitContainer ??
    (source && list.contains(source) && source !== list ? source.parentElement : null) ??
    findAll(list, '.w-dyn-items')[0] ??
    list;

  const isTemplateOnly =
    !!source &&
    options.hasFeed &&
    (source instanceof HTMLTemplateElement ||
      !container.contains(source) ||
      (source.hasAttribute('wfl-template') && !source.matches('.w-dyn-item') && !idOf(source)));

  const children = Array.from(container.children) as HTMLElement[];
  const candidates = children.filter(
    (el) =>
      !(isTemplateOnly && el === source) &&
      !el.hasAttribute('wfl-static') &&
      !el.matches('template, script, style'),
  );
  const marked = candidates.filter(
    (el) => el.matches('.w-dyn-item') || el === source || !!idOf(el),
  );
  // Without a feed the cards are the data, so in plain markup every child is a card.
  const serverCards = marked.length || options.hasFeed ? marked : candidates;
  if (isTemplateOnly && source && source.parentElement === container) source.remove();

  // Anything else in the container (a promo tile, a grid sizer) keeps its position.
  const statics = children
    .filter(
      (el) => el !== source && !serverCards.includes(el) && !el.matches('template, script, style'),
    )
    .map((el) => ({ el, index: children.indexOf(el) }));

  const cards = new Map<string, HTMLElement>();
  const cardElements = new WeakSet<Element>(serverCards);
  const pageItems: RawItem[] = [];
  let unkeyed = 0;
  serverCards.forEach((card, i) => {
    let id = idOf(card);
    if (!id) {
      unkeyed++;
      id = `wfl-card-${i + 1}`;
    }
    if (!cards.has(id)) cards.set(id, card);
    pageItems.push({ ...readText(card), ...readRawItem(keyed(card) ?? card, card), [key]: id });
  });

  const template = source ? prepareTemplate(source) : null;
  const repeaters = collectRepeaters([...(template ? [template] : []), ...serverCards]);
  const snapshots = new Map<string, string>();
  let ctx: BindContext = { types: {}, locale, repeaters };

  function fill(card: HTMLElement, item: Item): void {
    const el = keyed(card) ?? card;
    // Refresh the data-* attributes copied from the template's item (custom code may read them).
    const raw = readRawItem(el);
    for (const field of Object.keys(raw)) {
      const value = item[field];
      if (field === key || value === undefined) continue;
      const attribute = `data-${field.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      if (el.hasAttribute(attribute)) el.setAttribute(attribute, String(value));
    }
    el.setAttribute(
      el.hasAttribute('data-id') && !el.hasAttribute(keyAttr) ? 'data-id' : keyAttr,
      item.id,
    );
    fillCard(card, item, ctx);
  }

  function cardFor(item: Item): HTMLElement {
    const existing = cards.get(item.id);
    if (existing) return existing;
    if (!template) {
      throw new Error(
        `list "${name}" has no card to clone: the Collection List is empty and there is no ` +
          'wfl-template element',
      );
    }
    const card = document.importNode(template, true);
    fill(card, item);
    cards.set(item.id, card);
    cardElements.add(card);
    return card;
  }

  const current = () =>
    (Array.from(container.children) as HTMLElement[]).filter((el) => cardElements.has(el));

  return {
    container,
    initialCount: serverCards.length,
    unkeyed,
    templateFields: template
      ? findAll(template, '[wfl-field]')
          .filter((el) => !el.closest('[wfl-each]'))
          .map((el) => attr(el, 'wfl-field'))
          .filter((spec) => !spec.includes('{'))
          .map(camelCase)
      : [],

    isInCard(el) {
      for (let node: Element | null = el; node && node !== container; node = node.parentElement) {
        if (cardElements.has(node) || (node === source && isTemplateOnly)) return true;
      }
      return false;
    },

    readPageItems: () => pageItems,

    setItems(items, types) {
      ctx = { ...ctx, types };
      const ids = new Set<string>();
      for (const item of items) {
        ids.add(item.id);
        const snapshot = JSON.stringify(item);
        const previous = snapshots.get(item.id);
        const card = cards.get(item.id);
        if (card && previous !== undefined && previous !== snapshot) fill(card, item);
        snapshots.set(item.id, snapshot);
      }
      for (const id of [...snapshots.keys()]) if (!ids.has(id)) snapshots.delete(id);
      // Cards still on screen are removed by the next render.
      for (const id of [...cards.keys()]) if (!ids.has(id)) cards.delete(id);
    },

    render(visible) {
      const before = new Set(current());
      // Create every card first: if one fails, the DOM is untouched.
      const wanted: HTMLElement[] = visible.map(cardFor);
      const after = new Set(wanted);

      const desired = [...wanted];
      if (wanted.length) {
        for (const { el, index } of statics) {
          desired.splice(Math.min(index, desired.length), 0, el);
        }
      }

      const keep = new Set<Element>(desired);
      const removed = [...before].filter((el) => !after.has(el));
      for (const el of removed) el.remove();
      for (const { el } of statics) if (!keep.has(el)) el.remove();

      let cursor = container.firstElementChild;
      for (const el of desired) {
        if (el === cursor) cursor = cursor.nextElementSibling;
        else container.insertBefore(el, cursor);
      }
      return { added: wanted.filter((el) => !before.has(el)), removed };
    },

    firstCard: () => current()[0] ?? null,
    lastCard: () => current().pop() ?? null,
  };
}

/** Field values shown in a card, as a fallback for lists without a feed and `data-*` values. */
function readText(card: Element): RawItem {
  const raw: RawItem = {};
  for (const el of findAll(card, '[wfl-field]')) {
    const spec = attr(el, 'wfl-field');
    const field = camelCase(spec);
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (field && !spec.includes('{') && raw[field] === undefined) raw[field] = text;
  }
  for (const host of findAll(card, '[wfl-each]')) {
    const entries = Array.from(host.querySelectorAll('.w-dyn-item'));
    raw[camelCase(attr(host, 'wfl-each'))] = (entries.length ? entries : Array.from(host.children))
      .map((el) => (el.textContent ?? '').trim())
      .filter(Boolean);
  }
  return raw;
}

function prepareTemplate(source: HTMLElement): HTMLElement | null {
  const root =
    source instanceof HTMLTemplateElement
      ? (source.content.firstElementChild as HTMLElement | null)
      : source;
  if (!root) return null;
  // Ids are kept on purpose: Webflow styles grid children by id (`#w-node-...`) and repeats
  // those ids in every Collection Item itself.
  const template = root.cloneNode(true) as HTMLElement;
  template.hidden = false;
  template.removeAttribute('wfl-template');
  if (template.style.display === 'none') template.style.removeProperty('display');
  for (const el of findAll(template, '.w--current')) {
    el.classList.remove('w--current');
    el.removeAttribute('aria-current');
  }
  return template;
}
