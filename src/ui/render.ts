/** Finds the cards and the template of a list, and keeps the DOM in step with the results. */
import type { Combined } from '../data/combine';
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
  /** Every Collection List merged into this list (the first holds the container). */
  readonly roots: HTMLElement[];
  /** Number of cards rendered by Webflow. */
  readonly initialCount: number;
  /** Fields used by `wfl-field` in the template (for debug warnings). */
  readonly templateFields: string[];
  /** Server-rendered cards without a key attribute. They cannot be matched with feed items. */
  readonly unkeyed: number;
  isInCard(el: Element): boolean;
  /** Items described by the cards themselves, one array per Collection List (no feed). */
  readPageItems(): RawItem[][];
  /** Replaces the item set: refreshes changed cards and forgets removed ones. */
  setItems(items: readonly Item[], types: TypeHints, combined?: Combined): void;
  render(visible: readonly Item[]): RenderResult;
  lastCard(): HTMLElement | null;
  firstCard(): HTMLElement | null;
}

export interface RendererOptions {
  list: HTMLElement;
  name: string;
  key: string;
  locale: string | undefined;
  /** Number of feeds. `0`: the cards on the page are the items. */
  feeds: number;
}

/** External `<template wfl-template="name">` elements, in document order. */
function externalTemplates(list: HTMLElement, name: string): HTMLElement[] {
  return findAll(document, '[wfl-template]').filter(
    (el) => attr(el, 'wfl-template') === name && !list.contains(el),
  );
}

function findTemplate(list: HTMLElement, external: HTMLElement | undefined): HTMLElement | null {
  const explicit = list.querySelector<HTMLElement>('[wfl-template]') ?? external;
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
  const hasFeed = options.feeds > 0;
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

  /** One part of the list: a Collection List, or the whole list element. */
  function scan(root: HTMLElement, external: HTMLElement | undefined, explicit?: HTMLElement) {
    const source = hasFeed
      ? findTemplate(root, external)
      : root.querySelector<HTMLElement>('.w-dyn-item, [data-id]');
    const container =
      explicit ??
      (source && root.contains(source) && source !== root ? source.parentElement : null) ??
      findAll(root, '.w-dyn-items')[0] ??
      root;
    const templateOnly =
      !!source &&
      hasFeed &&
      (source instanceof HTMLTemplateElement ||
        !container.contains(source) ||
        (source.hasAttribute('wfl-template') && !source.matches('.w-dyn-item') && !idOf(source)));

    const children = Array.from(container.children) as HTMLElement[];
    const candidates = children.filter(
      (el) =>
        !(templateOnly && el === source) &&
        !el.hasAttribute('wfl-static') &&
        !el.matches('template, script, style'),
    );
    const marked = candidates.filter(
      (el) => el.matches('.w-dyn-item') || el === source || !!idOf(el),
    );
    // Without a feed the cards are the data, so in plain markup every child is a card.
    const cards = marked.length || hasFeed ? marked : candidates;
    if (templateOnly && source && source.parentElement === container) source.remove();
    return { root, source, container, templateOnly, children, cards };
  }

  // Several Collection Lists inside one wfl-list are merged into the first one.
  const explicitContainer = findAll(list, '[wfl-items]')[0];
  const lists = explicitContainer ? [] : collectionLists(list);
  const externals = externalTemplates(list, name);
  const parts =
    lists.length > 1
      ? lists.map((el) => scan(el.closest<HTMLElement>('.w-dyn-list') ?? el, undefined))
      : // With more feeds than lists, external templates are for the other feeds.
        [scan(list, options.feeds > 1 ? undefined : externals[0], explicitContainer)];
  const main = parts[0] as (typeof parts)[number];
  const { container } = main;
  const sources = hasFeed ? options.feeds : parts.length;
  const sourceOfPart = (part: number) => Math.min(part, sources - 1);

  // Anything else in the container (a promo tile, a grid sizer) keeps its position.
  const statics = main.children
    .filter(
      (el) =>
        el !== main.source && !main.cards.includes(el) && !el.matches('template, script, style'),
    )
    .map((el) => ({ el, index: main.children.indexOf(el) }));

  const cards = new Map<string, HTMLElement>();
  const cardElements = new WeakSet<Element>();
  const serverCards: { card: HTMLElement; source: number; id: string }[] = [];
  const pageItems: RawItem[][] = parts.map(() => []);
  let unkeyed = 0;
  parts.forEach((part, p) => {
    for (const card of part.cards) {
      let id = idOf(card);
      if (!id) {
        unkeyed++;
        id = `wfl-card-${serverCards.length + 1}`;
      }
      serverCards.push({ card, source: sourceOfPart(p), id });
      cardElements.add(card);
      // Until the data is merged, an id taken twice keeps the card of the earlier list.
      if (!cards.has(id)) cards.set(id, card);
      pageItems[p]?.push({
        ...readText(card),
        ...readRawItem(keyed(card) ?? card, card),
        [key]: id,
      });
    }
  });
  let keyedByData = parts.length < 2;

  // One template per source; the first one found stands in for the others.
  const templates: (HTMLElement | null)[] = [];
  const spare = [...externals];
  for (let i = 0; i < Math.max(sources, 1); i++) {
    const part = parts[i];
    const own = part && part.source ? part.source : (spare.shift() ?? null);
    templates.push(own ? prepareTemplate(own) : null);
  }
  const fallback = templates.find(Boolean) ?? null;
  const templateOnly = new Set(parts.filter((p) => p.templateOnly).map((p) => p.source));
  const allCards = serverCards.map((s) => s.card);
  const repeaters = collectRepeaters([
    ...templates.filter((t): t is HTMLElement => !!t),
    ...allCards,
  ]);
  const snapshots = new Map<string, string>();
  let sourceOf = new Map<string, number>();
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
    setKey(card, item.id);
    fillCard(card, item, ctx);
  }

  function setKey(card: HTMLElement, id: string): void {
    const el = keyed(card) ?? card;
    el.setAttribute(
      el.hasAttribute('data-id') && !el.hasAttribute(keyAttr) ? 'data-id' : keyAttr,
      id,
    );
  }

  function cardFor(item: Item): HTMLElement {
    const existing = cards.get(item.id);
    if (existing) return existing;
    const template = templates[sourceOf.get(item.id) ?? 0] ?? fallback;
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
    roots: parts.map((p) => p.root),
    initialCount: main.cards.length,
    unkeyed,
    templateFields: [
      ...new Set(
        templates.flatMap((template) =>
          template
            ? findAll(template, '[wfl-field]')
                .filter((el) => !el.closest('[wfl-each]'))
                .map((el) => attr(el, 'wfl-field'))
                .filter((spec) => !spec.includes('{'))
                .map(camelCase)
            : [],
        ),
      ),
    ],

    isInCard(el) {
      for (let node: Element | null = el; node && node !== list; node = node.parentElement) {
        if (cardElements.has(node) || templateOnly.has(node as HTMLElement)) return true;
      }
      return false;
    },

    readPageItems: () => pageItems,

    setItems(items, types, combined) {
      ctx = { ...ctx, types };
      if (combined) sourceOf = combined.sourceOf;
      if (!keyedByData && combined) {
        // Cards of later lists take the ids their items got when the data was merged.
        keyedByData = true;
        for (const [id, card] of [...cards]) if (allCards.includes(card)) cards.delete(id);
        for (const entry of serverCards) {
          const id = combined.idFor(entry.source, entry.id);
          if (cards.has(id)) continue;
          if (id !== entry.id) setKey(entry.card, id);
          entry.id = id;
          cards.set(id, entry.card);
        }
      }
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
      // Cards of the other Collection Lists move into the first one when they are shown.
      const before = new Set([
        ...current(),
        ...allCards.filter((el) => el.isConnected && el.parentElement !== container),
      ]);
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

/** Top-level Collection Lists inside `list` (not the nested lists inside cards). */
function collectionLists(list: HTMLElement): HTMLElement[] {
  if (list.matches('.w-dyn-items')) return [list];
  return findAll(list, '.w-dyn-items').filter((el) => {
    const item = el.parentElement?.closest('.w-dyn-item');
    return !item || !list.contains(item);
  });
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
