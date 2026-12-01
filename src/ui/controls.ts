/**
 * Binds filter, range, search, sort and clear controls.
 * A control can be a native input/select, a wrapper around one (Webflow puts custom attributes on
 * the label), or any other element used as a toggle button. Several controls may drive the same
 * filter; all of them follow the state.
 */
import type { Scope } from '../scope';
import { camelCase, parseTypeHints, type TypeHints } from '../data/source';
import { normalizeText } from '../engine/normalize';
import { normalizeSort, parseSort } from '../engine/sort';
import type { FilterDef, FilterOp, FilterState } from '../engine/types';
import {
  asButton,
  attr,
  flag,
  inherited,
  isNative,
  nativeOf,
  optionalName,
  setDisabled,
  textOf,
  toggleClasses,
  type NativeControl,
} from '../utils/dom';

const OPS: readonly string[] = ['eq', 'contains', 'gte', 'lte', 'range'];
const IGNORED_INPUTS = ['submit', 'button', 'reset', 'hidden', 'file', 'image', 'password'];
/** Selecting this value (or an empty one) clears the filter: the "All" option. */
const ALL = '*';

type Kind = 'check' | 'radio' | 'select' | 'input' | 'button';

export interface FilterControl {
  el: HTMLElement;
  kind: Kind;
  key: string;
  /** Option value (`check`, `radio`, `button`). Empty means "All". */
  value: string;
  label: string;
  /** Element that represents the option: gets the active class, facet count, hide/disable. */
  option: HTMLElement;
  /** `button` only: choosing it replaces the other values. */
  single: boolean;
}

interface RangeControl {
  el: NativeControl;
  field: string;
  bound: 'min' | 'max';
}

interface SortControl {
  el: HTMLElement;
  spec: string;
}

export interface ControlHooks {
  scope: Scope;
  signal: AbortSignal;
  getState(): FilterState;
  /** `typing` updates replace the current history entry instead of adding one. */
  update(change: (state: FilterState) => void, typing?: boolean): void;
  clear(field?: string): void;
  defaultSort: string;
  warn(message: string): void;
}

export interface Controls {
  readonly filters: readonly FilterControl[];
  /** Filter definitions found so far, by key. */
  readonly defs: Map<string, FilterDef>;
  readonly ranges: Set<string>;
  readonly searchFields: Set<string>;
  readonly types: TypeHints;
  /** Finds and binds new controls (also after options were generated). */
  scan(): void;
  /** Initial selection declared in the markup (`checked`, `selected`, `value`, `wfl-default`). */
  addDefaults(state: FilterState): void;
  sync(state: FilterState): void;
  setBusy(busy: boolean): void;
  /** Applies text typed in the last moments, before its debounce ends. */
  flush(): void;
  /** Sets `min`/`max` of `wfl-range-auto` inputs from the data. */
  setExtents(
    extent: (field: string) => [number, number] | null,
    types: (f: string) => string,
  ): void;
  /** Display label of a filter value. */
  labelOf(key: string, value: string): string;
  sortLabel(spec: string): string;
}

const same = (a: string, b: string) => normalizeText(a) === normalizeText(b);
const isCheckable = (el: Element): el is HTMLInputElement =>
  el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio');
const isSlider = (el: Element) => el instanceof HTMLInputElement && el.type === 'range';

/** The controls behind a `[wfl-filter]` element, which can wrap one option or a whole group. */
function expand(holder: HTMLElement): HTMLElement[] {
  if (isNative(holder)) return [holder];
  const own = (el: Element) =>
    el.closest('[wfl-filter]') === holder &&
    !el.closest('[wfl-search], [wfl-range-min], [wfl-range-max], [wfl-sort-control]');
  const inside = Array.from(
    holder.querySelectorAll<HTMLElement>('input, select, textarea, [wfl-value]'),
  ).filter(own);
  const natives = inside.filter(
    (el) => isNative(el) && !IGNORED_INPUTS.includes((el as HTMLInputElement).type),
  );
  const buttons = inside.filter(
    (el) => !isNative(el) && el.tagName !== 'OPTION' && !natives.some((n) => el.contains(n)),
  );
  return natives.length || buttons.length ? [...natives, ...buttons] : [holder];
}

/** Value of an option: `wfl-value`, then the control's own value (unless "on"), then its label. */
function valueFor(el: HTMLElement, holder: HTMLElement, label: string): string {
  const owner = el.closest('[wfl-value]');
  const explicit = owner && holder.contains(owner) ? attr(owner, 'wfl-value') : null;
  const native = isCheckable(el) ? (el.getAttribute('value') ?? 'on').trim() : 'on';
  const value = explicit ?? (native !== 'on' ? native : label);
  return value === ALL ? '' : value;
}

function optionValue(option: HTMLOptionElement): string {
  const value = option.hasAttribute('wfl-value') ? attr(option, 'wfl-value') : option.value;
  return value === ALL ? '' : value;
}

/** Sets a property only when it differs, so the caret and custom widgets are left alone. */
function assign(el: NativeControl, value: string): void {
  if (el.value !== value) el.value = value;
}

/**
 * Webflow's custom checkboxes and radios show their state on a sibling div. Webflow toggles that
 * class on user events, so this must run after those handlers (it does: rendering is deferred to
 * the next frame), and it always sets the final state.
 */
function syncWebflowInput(el: HTMLInputElement): void {
  for (const sibling of Array.from(el.parentElement?.children ?? [])) {
    if (sibling !== el && sibling.matches('.w-checkbox-input, .w-radio-input')) {
      sibling.classList.toggle('w--redirected-checked', el.checked);
    }
  }
}

function setActive(el: HTMLElement, active: boolean): void {
  toggleClasses(el, inherited(el, 'wfl-active-class') || 'is-wfl-active', active);
}

export function createControls(hooks: ControlHooks): Controls {
  const { scope, signal, update } = hooks;
  const known = new WeakMap<HTMLElement, FilterControl>();
  const bound = new WeakSet<Element>();
  const busy = new Map<HTMLElement, true>();
  const pending = new Map<Element, { timer: number; run: () => void }>();
  const defs = new Map<string, FilterDef>();
  const ranges = new Set<string>();
  const searchFields = new Set<string>();
  const types: TypeHints = {};

  let filters: FilterControl[] = [];
  let rangeControls: RangeControl[] = [];
  let searches: NativeControl[] = [];
  let sortSelects: HTMLSelectElement[] = [];
  let sortOptions: SortControl[] = [];
  let clears: HTMLElement[] = [];
  let isBusy = false;

  const once = (el: Element, bind: () => void) => {
    if (bound.has(el)) return;
    bound.add(el);
    bind();
  };

  const flush = () => {
    for (const { run } of [...pending.values()]) run();
  };

  /** Discrete change: first apply anything still being typed. */
  const commit = (change: (state: FilterState) => void) => {
    flush();
    update(change);
  };

  /** Runs `apply` 200 ms (`wfl-debounce`) after the last keystroke, or right away on `change`. */
  const onTyping = (el: NativeControl, apply: (value: string, state: FilterState) => void) => {
    const custom = inherited(el, 'wfl-debounce');
    const delay = custom && Number(custom) >= 0 ? Number(custom) : 200;
    const run = () => {
      clearTimeout(pending.get(el)?.timer);
      pending.delete(el);
      update((state) => apply(el.value, state), true);
    };
    const schedule = () => {
      clearTimeout(pending.get(el)?.timer);
      pending.set(el, { timer: window.setTimeout(run, delay), run });
    };
    el.addEventListener('input', schedule, { signal });
    el.addEventListener('change', () => pending.get(el)?.run(), { signal });
    signal.addEventListener('abort', () => clearTimeout(pending.get(el)?.timer));
  };

  const toggle = (values: string[], value: string, on: boolean) => {
    const rest = values.filter((v) => !same(v, value));
    return on ? [...rest, value] : rest;
  };

  const has = (state: FilterState, { key, value }: FilterControl) => {
    const selected = state.values[key] ?? [];
    return value ? selected.some((v) => same(v, value)) : !selected.length;
  };

  function bindFilter(control: FilterControl): void {
    const { el, kind, key, value, single } = control;
    const set = (next: (current: string[]) => string[]) =>
      commit((state) => {
        state.values[key] = value || kind === 'select' ? next(state.values[key] ?? []) : [];
      });

    if (kind === 'button') {
      asButton(el, signal, () => {
        const on = !has(hooks.getState(), control);
        set((current) => (single ? (on ? [value] : []) : toggle(current, value, on)));
      });
    } else if (kind === 'check') {
      const input = el as HTMLInputElement;
      input.addEventListener('change', () => set((v) => toggle(v, value, input.checked)), {
        signal,
      });
    } else if (kind === 'radio') {
      el.addEventListener('change', () => set(() => [value]), { signal });
    } else if (kind === 'select') {
      const select = el as HTMLSelectElement;
      select.addEventListener(
        'change',
        () => set(() => Array.from(select.selectedOptions, optionValue).filter(Boolean)),
        { signal },
      );
    } else {
      onTyping(el as NativeControl, (text, state) => {
        state.values[key] = text.trim() ? [text.trim()] : [];
      });
    }
  }

  function describe(
    el: HTMLElement,
    holder: HTMLElement,
    everyControl: readonly HTMLElement[],
  ): FilterControl {
    const field = camelCase(attr(holder, 'wfl-filter'));
    const rawOp = inherited(el, 'wfl-op');
    const op = (OPS.includes(rawOp) ? rawOp : 'eq') as FilterOp;
    const key = op === 'gte' || op === 'lte' ? `${field}:${op}` : field;

    const kind: Kind = isCheckable(el)
      ? el.type === 'radio'
        ? 'radio'
        : 'check'
      : el instanceof HTMLSelectElement
        ? 'select'
        : isNative(el)
          ? 'input'
          : 'button';

    const marked = el.closest<HTMLElement>('[wfl-hide-empty], [wfl-disable-empty]');
    const option =
      el.closest<HTMLElement>('[wfl-option]') ??
      (marked && !everyControl.some((other) => other !== el && marked.contains(other))
        ? marked
        : null) ??
      el.closest('label') ??
      (el as HTMLInputElement).labels?.[0] ??
      el;
    const label =
      attr(el, 'wfl-label') ||
      attr(option, 'wfl-label') ||
      (kind === 'select' || kind === 'input'
        ? ''
        : textOf(option.querySelector('[wfl-option-label], .w-form-label') ?? option)) ||
      attr(el, 'aria-label');

    const single =
      kind === 'button'
        ? flag(el, 'wfl-single')
        : kind !== 'check' && !(el as HTMLSelectElement).multiple;
    const existing = defs.get(key);
    if (!existing) {
      const match = !single && inherited(el, 'wfl-match') === 'all' ? 'all' : 'any';
      defs.set(key, { key, field, op, match });
    } else if (existing.op !== op) {
      hooks.warn(`filter "${key}" uses both wfl-op="${existing.op}" and "${op}"; using the first`);
    }
    Object.assign(types, parseTypeHints(`${field}:${inherited(el, 'wfl-type')}`));

    const value = kind === 'select' || kind === 'input' ? '' : valueFor(el, holder, label);
    return { el, kind, key, value, label: label || value, option, single };
  }

  function scanFilters(): void {
    const found: Array<{ el: HTMLElement; holder: HTMLElement }> = [];
    for (const holder of scope.all('[wfl-filter]')) {
      if (!attr(holder, 'wfl-filter')) {
        hooks.warn('found an empty wfl-filter attribute; it needs a field name');
        continue;
      }
      const controls = expand(holder);
      // A holder that only wraps other filters, or options not generated yet, is not a control itself.
      if (
        controls[0] === holder &&
        !isNative(holder) &&
        (holder.hasAttribute('wfl-options') || holder.querySelector('[wfl-filter], [wfl-options]'))
      ) {
        continue;
      }
      for (const el of controls) found.push({ el, holder });
    }
    const elements = found.map(({ el }) => el);
    filters = found.map(({ el, holder }) => {
      const control = known.get(el) ?? describe(el, holder, elements);
      known.set(el, control);
      return control;
    });
    for (const control of filters) once(control.el, () => bindFilter(control));
  }

  function scanRanges(): void {
    rangeControls = [];
    for (const holder of scope.all('[wfl-range-min], [wfl-range-max]')) {
      const el = nativeOf(holder);
      const field = camelCase(inherited(holder, 'wfl-range'));
      if (!el || !field) {
        hooks.warn('wfl-range-min/max needs an input and a wfl-range="field" on it or around it');
        continue;
      }
      const side = holder.hasAttribute('wfl-range-min') ? 'min' : 'max';
      ranges.add(field);
      Object.assign(types, parseTypeHints(`${field}:${inherited(holder, 'wfl-type')}`));
      rangeControls.push({ el, field, bound: side });
      once(el, () =>
        onTyping(el, (text, state) => {
          const range = { ...state.ranges[field] };
          const value = atExtreme(el as HTMLInputElement, side, text) ? '' : text.trim();
          if (value) range[side] = value;
          else Reflect.deleteProperty(range, side);
          state.ranges[field] = range;
        }),
      );
    }
  }

  function scanSort(): void {
    sortSelects = [];
    for (const holder of scope.all('[wfl-sort-control]')) {
      const select = nativeOf(holder);
      if (!(select instanceof HTMLSelectElement)) continue;
      sortSelects.push(select);
      once(select, () =>
        select.addEventListener(
          'change',
          () => {
            const spec = sortSpecOf(select.selectedOptions[0]);
            commit((state) => (state.sort = spec || hooks.defaultSort));
          },
          { signal },
        ),
      );
    }

    sortOptions = [];
    for (const holder of scope.all('[wfl-sort-value]')) {
      if (holder.tagName === 'OPTION') continue;
      const radio = nativeOf(holder);
      const el = radio && isCheckable(radio) ? radio : holder;
      const spec = attr(holder, 'wfl-sort-value');
      sortOptions.push({ el, spec });
      once(el, () => {
        if (isCheckable(el)) {
          el.addEventListener(
            'change',
            () => commit((state) => (state.sort = normalizeSort(spec) || hooks.defaultSort)),
            { signal },
          );
          return;
        }
        asButton(el, signal, () =>
          commit((state) => {
            const asc = normalizeSort(spec);
            // Without a direction, pressing again reverses the order (table headers).
            state.sort =
              spec && !spec.includes(':') && state.sort === asc
                ? asc.replace(/:asc$/, ':desc')
                : asc || hooks.defaultSort;
          }),
        );
      });
    }
  }

  const sortSpecOf = (option: HTMLOptionElement | undefined) =>
    option
      ? normalizeSort(
          option.hasAttribute('wfl-sort-value') ? attr(option, 'wfl-sort-value') : option.value,
        )
      : '';

  /** A slider at the end of its track means "no limit". */
  function atExtreme(el: HTMLInputElement, side: 'min' | 'max', value: string): boolean {
    if (!isSlider(el)) return false;
    return side === 'min'
      ? Number(value) <= Number(el.min || 0)
      : Number(value) >= Number(el.max || 100);
  }

  function scanForms(): void {
    const elements: Element[] = [
      ...filters.map((c) => c.el),
      ...rangeControls.map((c) => c.el),
      ...searches,
      ...sortSelects,
    ];
    const forms = new Set<HTMLFormElement>();
    for (const root of scope.all('[wfl-filters]')) {
      const around = root.closest('form');
      if (around) forms.add(around);
      for (const form of Array.from(root.querySelectorAll('form'))) forms.add(form);
    }
    for (const el of elements) {
      const form = el.closest('form');
      if (form) forms.add(form);
    }
    for (const form of forms) {
      once(form, () => {
        // Capture phase, stopping everything: Webflow would otherwise send the form.
        form.addEventListener(
          'submit',
          (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
            flush();
          },
          { signal, capture: true },
        );
        form.addEventListener(
          'reset',
          (event) => {
            event.preventDefault();
            flush();
            hooks.clear();
          },
          { signal },
        );
      });
    }
  }

  function scan(): void {
    scanFilters();
    scanRanges();

    searches = [];
    for (const holder of scope.all('[wfl-search]')) {
      const el = nativeOf(holder);
      if (!el) continue;
      searches.push(el);
      const names = optionalName(holder, 'wfl-search').split(',').map(camelCase).filter(Boolean);
      for (const name of names.length ? names : ['*']) searchFields.add(name);
      once(el, () => onTyping(el, (text, state) => (state.search = text)));
    }

    scanSort();

    clears = scope.all('[wfl-clear]');
    for (const el of clears) {
      once(el, () =>
        asButton(el, signal, () => {
          flush();
          hooks.clear(camelCase(optionalName(el, 'wfl-clear')) || undefined);
        }),
      );
    }

    scanForms();
    if (isBusy) setBusy(true);
  }

  function setBusy(next: boolean): void {
    isBusy = next;
    if (next) {
      const all: HTMLElement[] = [
        ...filters.map((c) => c.el),
        ...rangeControls.map((c) => c.el),
        ...searches,
        ...sortSelects,
        ...sortOptions.map((c) => c.el),
        ...clears,
      ];
      for (const el of all) {
        // Leave controls alone that the designer disabled.
        if (busy.has(el) || el.matches('[disabled], [aria-disabled="true"]')) continue;
        busy.set(el, true);
        setDisabled(el, true);
      }
    } else {
      for (const el of busy.keys()) setDisabled(el, false);
      busy.clear();
    }
    for (const root of scope.all('[wfl-filters]')) {
      if (next) root.setAttribute('aria-busy', 'true');
      else root.removeAttribute('aria-busy');
    }
  }

  function addDefaults(state: FilterState): void {
    const add = (key: string, value: string) => {
      const values = state.values[key] ?? [];
      if (value) state.values[key] = toggle(values, value, true);
    };
    for (const { el, kind, key, value } of filters) {
      if (kind === 'select') {
        for (const option of Array.from((el as HTMLSelectElement).options)) {
          if (option.defaultSelected) add(key, optionValue(option));
        }
      } else if (kind === 'input') {
        add(key, ((el as HTMLInputElement).defaultValue ?? '').trim());
      } else if (
        (isCheckable(el) && el.defaultChecked) ||
        (el.closest('[wfl-default]') && flag(el, 'wfl-default'))
      ) {
        add(key, value);
      }
    }
    for (const { el, field, bound: side } of rangeControls) {
      const value = ((el as HTMLInputElement).defaultValue ?? '').trim();
      if (value && !isSlider(el)) {
        state.ranges[field] = { ...state.ranges[field], [side]: value };
      }
    }
    for (const el of searches) {
      state.search = state.search || ((el as HTMLInputElement).defaultValue ?? '');
    }
  }

  function sync(state: FilterState): void {
    for (const control of filters) {
      const { el, kind, key } = control;
      if (kind === 'select') {
        const selected = state.values[key] ?? [];
        const select = el as HTMLSelectElement;
        const options = Array.from(select.options);
        const isOn = (o: HTMLOptionElement) => {
          const value = optionValue(o);
          return value ? selected.some((v) => same(v, value)) : !selected.length;
        };
        if (select.multiple) for (const option of options) option.selected = isOn(option);
        else select.selectedIndex = options.findIndex(isOn);
        setActive(control.option, selected.length > 0);
        continue;
      }
      if (kind === 'input') {
        if (!pending.has(el)) assign(el as NativeControl, state.values[key]?.[0] ?? '');
        continue;
      }
      const active = has(state, control);
      if (isCheckable(el)) {
        el.checked = active;
        syncWebflowInput(el);
      } else {
        el.setAttribute('aria-pressed', String(active));
      }
      setActive(control.option, active);
    }

    for (const { el, field, bound: side } of rangeControls) {
      if (pending.has(el)) continue;
      const value = state.ranges[field]?.[side] ?? '';
      const input = el as HTMLInputElement;
      const extreme = side === 'min' ? input.min || '0' : input.max || '100';
      assign(el, value || (isSlider(el) ? extreme : ''));
    }
    for (const el of searches) if (!pending.has(el)) assign(el, state.search);

    for (const select of sortSelects) {
      const options = Array.from(select.options);
      const exact = options.findIndex((o) => sortSpecOf(o) === state.sort);
      select.selectedIndex = exact >= 0 ? exact : options.findIndex((o) => !sortSpecOf(o));
    }
    for (const { el, spec } of sortOptions) {
      const own = normalizeSort(spec);
      const current = parseSort(state.sort)[0];
      const directionless = !!spec && !spec.includes(':');
      const active = directionless
        ? current?.field === camelCase(spec)
        : (own || hooks.defaultSort) === state.sort;
      if (isCheckable(el)) {
        el.checked = active;
        syncWebflowInput(el);
      } else {
        el.setAttribute('aria-pressed', String(active));
      }
      setActive(el.closest('label') ?? el, active);
      if (directionless && active && current) el.setAttribute('wfl-sort-dir', current.dir);
      else el.removeAttribute('wfl-sort-dir');
    }
  }

  return {
    get filters() {
      return filters;
    },
    defs,
    ranges,
    searchFields,
    types,
    scan,
    addDefaults,
    sync,
    setBusy,
    flush,

    setExtents(extent, typeOf) {
      for (const { el, field } of rangeControls) {
        if (!flag(el, 'wfl-range-auto') || !(el instanceof HTMLInputElement)) continue;
        const bounds = extent(field);
        if (!bounds) continue;
        const [min, max] =
          typeOf(field) === 'date'
            ? bounds.map((t) => new Date(t).toISOString().slice(0, 10))
            : [Math.floor(bounds[0]), Math.ceil(bounds[1])];
        el.min = String(min);
        el.max = String(max);
      }
    },

    labelOf(key, value) {
      for (const control of filters) {
        if (control.key !== key) continue;
        if (control.kind === 'select') {
          const options = Array.from((control.el as HTMLSelectElement).options);
          const option = options.find((o) => same(optionValue(o), value));
          if (option) return option.text.trim();
        } else if (control.kind !== 'input' && same(control.value, value)) {
          return control.label;
        }
      }
      return value;
    },

    sortLabel(spec) {
      for (const select of sortSelects) {
        const option = Array.from(select.options).find((o) => sortSpecOf(o) === spec);
        if (option) return option.text.trim();
      }
      for (const control of sortOptions) {
        if (normalizeSort(control.spec) === spec) {
          return attr(control.el, 'wfl-label') || textOf(control.el.closest('label') ?? control.el);
        }
      }
      return '';
    },
  };
}
