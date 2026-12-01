/** Load-more button, infinite scroll and numbered pages. */
import type { Mode } from '../config';
import { positiveInt } from '../config';
import type { Scope } from '../scope';
import {
  asButton,
  attr,
  findAll,
  inherited,
  leafOf,
  setDisabled,
  setVisible,
  toggleClasses,
} from '../utils/dom';

/** Pages to show around the current one. `null` marks a gap. Gaps of one page are filled in. */
export function pageWindow(page: number, pages: number, siblings = 1): Array<number | null> {
  const shown = new Set([1, pages]);
  for (let n = page - siblings; n <= page + siblings; n++) if (n >= 1 && n <= pages) shown.add(n);
  const out: Array<number | null> = [];
  let previous = 0;
  for (const n of [...shown].sort((a, b) => a - b)) {
    if (n - previous === 2) out.push(n - 1);
    else if (n - previous > 2) out.push(null);
    out.push(n);
    previous = n;
  }
  return out;
}

export interface PaginationOptions {
  scope: Scope;
  signal: AbortSignal;
  mode: Mode;
  /** How far before the end `infinite` loads more, in px. */
  margin: number;
  lastCard(): Element | null;
  getPage(): number;
  goTo(page: number): void;
  /** `byUser` is `false` when scrolling triggered it. */
  more(byUser: boolean): void;
}

export interface Pagination {
  sync(page: number, pages: number): void;
}

export function createPagination(options: PaginationOptions): Pagination {
  const { scope, signal, mode } = options;
  const batches = mode === 'more' || mode === 'infinite';
  const moreButtons = scope.all('[wfl-more]');
  const wrappers = scope.all('[wfl-pagination]');
  const steps = [
    ...scope.all('[wfl-page-prev]').map((el) => ({ el, delta: -1 })),
    ...scope.all('[wfl-page-next]').map((el) => ({ el, delta: 1 })),
  ];

  for (const el of moreButtons) asButton(el, signal, () => options.more(true));
  for (const { el, delta } of steps) {
    asButton(el, signal, () => options.goTo(options.getPage() + delta));
  }

  const lists = scope.all('[wfl-page-numbers]').map((host) => {
    const dots = host.querySelector<HTMLElement>('[wfl-page-dots]');
    const template =
      host.querySelector<HTMLElement>('[wfl-page-number]') ??
      (Array.from(host.children).find((el) => el !== dots) as HTMLElement | undefined) ??
      document.createElement('button');
    for (const el of findAll(template, '.w--current')) {
      el.classList.remove('w--current');
      el.removeAttribute('aria-current');
    }
    host.replaceChildren();
    return { host, dots, template, done: '' };
  });

  function syncNumbers(page: number, pages: number): void {
    for (const list of lists) {
      const siblings = attr(list.host, 'wfl-page-siblings');
      const entries = pageWindow(page, pages, siblings === '0' ? 0 : (positiveInt(siblings) ?? 1));
      const signature = `${page}/${entries.join()}`;
      if (signature === list.done) continue;
      list.done = signature;

      const hadFocus = list.host.contains(document.activeElement);
      let currentEl: HTMLElement | null = null;
      const nodes = entries.map((n) => {
        if (n === null) {
          if (list.dots) return list.dots.cloneNode(true) as HTMLElement;
          const gap = document.createElement('span');
          gap.textContent = '…';
          return gap;
        }
        const node = list.template.cloneNode(true) as HTMLElement;
        if (node instanceof HTMLButtonElement) node.type = 'button';
        (node.querySelector('[wfl-page-label]') ?? leafOf(node)).textContent = String(n);
        asButton(node, null, () => options.goTo(n));
        if (n === page) {
          node.setAttribute('aria-current', 'page');
          toggleClasses(node, inherited(list.host, 'wfl-active-class') || 'is-wfl-active', true);
          currentEl = node;
        }
        return node;
      });
      list.host.replaceChildren(...nodes);
      if (hadFocus) (currentEl as HTMLElement | null)?.focus({ preventScroll: true });
    }
  }

  let observer: IntersectionObserver | null = null;
  if (mode === 'infinite' && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) options.more(false);
      },
      { rootMargin: `0px 0px ${options.margin}px 0px` },
    );
    signal.addEventListener('abort', () => observer?.disconnect());
  }

  return {
    sync(page, pages) {
      const hasMore = page < pages;
      for (const el of moreButtons) setVisible(el, batches && hasMore);

      for (const el of wrappers) setVisible(el, mode === 'pages' && pages > 1);
      for (const { el, delta } of steps) {
        const disabled = mode !== 'pages' || page + delta < 1 || page + delta > pages;
        setDisabled(el, disabled);
        toggleClasses(el, inherited(el, 'wfl-disabled-class') || 'is-wfl-disabled', disabled);
      }
      if (mode === 'pages') syncNumbers(page, pages);

      if (observer) {
        // Watching the last card needs no extra element in the designer's layout. Observing again
        // reports the current position, so a tall screen keeps loading until it is full.
        observer.disconnect();
        const target = scope.all('[wfl-sentinel]')[0] ?? options.lastCard();
        if (hasMore && target) observer.observe(target);
      }
    },
  };
}
