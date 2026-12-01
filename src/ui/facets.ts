/** Facet counts, hiding/disabling of empty options, and options generated from the data. */
import type { Scope } from '../scope';
import { camelCase } from '../data/source';
import { attr, flag, leafOf, setDisabled, setVisible } from '../utils/dom';
import type { FilterControl } from './controls';

export function syncFacets(
  controls: readonly FilterControl[],
  count: (key: string, value: string) => number,
  total: (key: string) => number,
  isSelected: (key: string, value: string) => boolean,
): void {
  for (const { el, kind, key, value, option } of controls) {
    const hide = flag(el, 'wfl-hide-empty');
    const disable = flag(el, 'wfl-disable-empty');

    if (kind === 'select') {
      if (!hide && !disable) continue;
      for (const choice of Array.from((el as HTMLSelectElement).options)) {
        const raw = choice.hasAttribute('wfl-value') ? attr(choice, 'wfl-value') : choice.value;
        if (!raw || raw === '*') continue;
        const empty = !count(key, raw) && !choice.selected;
        choice.disabled = empty;
        choice.hidden = hide && empty;
      }
      continue;
    }
    if (kind === 'input') continue;

    const target = option.querySelector('[wfl-facet-count]');
    if (!target && !hide && !disable) continue;
    const n = value ? count(key, value) : total(key);
    if (target) target.textContent = String(n);
    if (!value) continue;

    // A selected option always stays available, otherwise it could not be switched off.
    const empty = n === 0 && !isSelected(key, value);
    if (hide) setVisible(option, !empty);
    if (disable) {
      setDisabled(el, empty);
      option.classList.toggle('is-wfl-disabled', empty);
    }
  }
}

interface OptionList {
  host: HTMLElement;
  field: string;
  /** `null` for a `<select>`. */
  template: HTMLElement | null;
  anchor: Comment | null;
  /** Values of the current options, to skip needless rebuilds. */
  done: string;
  nodes: Element[];
}

export interface OptionLists {
  /** Returns `true` when the options changed and controls must be scanned again. */
  sync(distinct: (field: string) => string[]): boolean;
}

/** Makes `wfl-options="size"` imply `wfl-filter="size"`. Call before the first control scan. */
export function prepareOptionLists(scope: Scope): void {
  for (const host of scope.all('[wfl-options]')) {
    if (!host.closest('[wfl-filter]') && !host.querySelector('[wfl-filter]')) {
      host.setAttribute('wfl-filter', attr(host, 'wfl-options'));
    }
  }
}

/**
 * `wfl-options="size"`: creates one option per distinct value. On a `<select>` it appends
 * `<option>`s; elsewhere it repeats `[wfl-option-template]` (or the first child).
 * Call after the first control scan: the template's controls define the filter.
 */
export function createOptionLists(scope: Scope, warn: (message: string) => void): OptionLists {
  const lists: OptionList[] = [];
  for (const host of scope.all('[wfl-options]')) {
    const field = camelCase(attr(host, 'wfl-options'));
    const list: OptionList = { host, field, template: null, anchor: null, done: '', nodes: [] };
    if (!(host instanceof HTMLSelectElement)) {
      list.template =
        host.querySelector<HTMLElement>('[wfl-option-template]') ??
        (host.firstElementChild as HTMLElement | null);
      if (!list.template?.parentElement) {
        warn(`wfl-options="${field}" needs a child to use as the option template`);
        continue;
      }
      list.anchor = document.createComment('wfl-options');
      list.template.parentElement.insertBefore(list.anchor, list.template);
      list.template.remove();
    }
    lists.push(list);
  }

  return {
    sync(distinct) {
      let changed = false;
      for (const list of lists) {
        const values = distinct(list.field);
        const signature = JSON.stringify(values);
        if (signature === list.done) continue;
        list.done = signature;
        changed = true;
        for (const node of list.nodes) node.remove();

        list.nodes = values.map((value, i) => {
          if (!list.template || !list.anchor) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            list.host.append(option);
            return option;
          }
          const node = list.template.cloneNode(true) as HTMLElement;
          node.hidden = false;
          makeIdsUnique(node, `-${list.field}-${i + 1}`);
          const label =
            node.querySelector('[wfl-option-label]') ??
            node.querySelector('.w-form-label') ??
            leafOf(node);
          label.textContent = value;
          const holder = node.matches('[wfl-filter]') ? node : node.querySelector('[wfl-filter]');
          (holder ?? node).setAttribute('wfl-value', value);
          list.anchor.parentNode?.insertBefore(node, list.anchor);
          return node;
        });
      }
      return changed;
    },
  };
}

/** Repeated ids would make every `<label for>` point at the first option. */
function makeIdsUnique(root: HTMLElement, suffix: string): void {
  const nodes = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const node of nodes) {
    if (node.id) node.id += suffix;
    if (node.hasAttribute('for')) node.setAttribute('for', attr(node, 'for') + suffix);
  }
}
