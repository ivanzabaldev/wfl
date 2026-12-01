/** Counters, status elements and active-filter tags. */
import type { Scope } from '../scope';
import { camelCase } from '../data/source';
import { formatValue } from '../utils/format';
import { asButton, attr, optionalName, setVisible } from '../utils/dom';

export type Status =
  'loading' | 'ready' | 'error' | 'empty' | 'results' | 'filtered' | 'unfiltered';

/** `wfl-empty` is the same as `wfl-visible="empty"`, and so on. */
const SHORTHANDS: readonly Status[] = ['loading', 'empty', 'error'];

export function syncVisibility(scope: Scope, statuses: ReadonlySet<Status>): void {
  for (const status of SHORTHANDS) {
    for (const el of scope.all(`[wfl-${status}]`)) setVisible(el, statuses.has(status));
  }
  for (const el of scope.all('[wfl-visible]')) {
    const wanted = attr(el, 'wfl-visible').split(/[\s,|]+/) as Status[];
    setVisible(
      el,
      wanted.some((status) => statuses.has(status)),
    );
  }
}

export interface Counts {
  results: number;
  total: number;
  shown: number;
  from: number;
  to: number;
  page: number;
  pages: number;
  /** Number of active filter values, ranges and search. */
  active: number;
}

export function syncCounts(scope: Scope, counts: Counts, locale: string | undefined): void {
  for (const el of scope.all('[wfl-count]')) {
    const name = (optionalName(el, 'wfl-count') || 'results') as keyof Counts;
    if (!(name in counts)) continue;
    if (name === 'results' && !el.closest('[aria-live]')) el.setAttribute('aria-live', 'polite');
    const text = formatValue(counts[name], attr(el, 'wfl-format'), locale);
    // Rewriting the same text would make some screen readers announce it again.
    if (el.textContent !== text) el.textContent = text;
  }
}

export interface ActiveTag {
  label: string;
  /** Field name, or `search`. */
  field: string;
  remove(): void;
}

export interface Tags {
  sync(tags: readonly ActiveTag[]): void;
}

export function createTags(scope: Scope, warn: (message: string) => void): Tags {
  const hosts = scope.all('[wfl-active-tags]').flatMap((host) => {
    const template = host.querySelector<HTMLElement>('[wfl-tag-template]');
    if (!template?.parentElement) {
      warn('wfl-active-tags needs a child with wfl-tag-template');
      return [];
    }
    const parent = template.parentElement;
    // Marks where the tags go, so a title or a "clear all" button around them stays in place.
    const anchor = document.createComment('wfl-tags');
    parent.insertBefore(anchor, template);
    template.remove();
    template.hidden = false;
    if (template.style.display === 'none') template.style.removeProperty('display');
    return [{ host, parent, anchor, template, nodes: [] as HTMLElement[] }];
  });

  return {
    sync(tags) {
      for (const entry of hosts) {
        const focused = entry.nodes.findIndex((node) => node.contains(document.activeElement));
        for (const node of entry.nodes) node.remove();

        const buttons: HTMLElement[] = [];
        entry.nodes = tags.map((tag) => {
          const node = entry.template.cloneNode(true) as HTMLElement;
          const label = node.querySelector('[wfl-tag-label]');
          const field = node.querySelector('[wfl-tag-field]');
          (label ?? node).textContent = tag.label;
          if (label && field) field.textContent = tag.field;
          const button = node.querySelector<HTMLElement>('[wfl-tag-remove]') ?? node;
          if (!button.hasAttribute('aria-label')) {
            button.setAttribute('aria-label', `${tag.label} ×`);
          }
          asButton(button, null, () => tag.remove());
          buttons.push(button);
          entry.parent.insertBefore(node, entry.anchor);
          return node;
        });

        setVisible(entry.host, tags.length > 0);
        // Keep keyboard users where they were after removing a tag.
        if (focused >= 0) buttons[Math.min(focused, buttons.length - 1)]?.focus();
      }
    },
  };
}

/** `wfl-selected="category"` / `"sort"`: shows the current choice, e.g. in a dropdown toggle. */
export function createSelectedLabels(scope: Scope): { sync(read: (n: string) => string): void } {
  const original = new WeakMap<Element, string>();
  return {
    sync(read) {
      for (const el of scope.all('[wfl-selected]')) {
        const fallback = original.get(el) ?? el.textContent ?? '';
        original.set(el, fallback);
        el.textContent = read(camelCase(attr(el, 'wfl-selected'))) || fallback;
      }
    },
  };
}
