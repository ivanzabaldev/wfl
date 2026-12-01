/** Writes item fields into a card (`wfl-field*`, `wfl-show-if`, `wfl-each`). */
import { camelCase, type Item, type TypeHints } from '../data/source';
import { attr, findAll, leafOf } from '../utils/dom';
import { parseCondition } from '../utils/condition';
import { formatValue } from '../utils/format';

export interface BindContext {
  types: TypeHints;
  locale: string | undefined;
  /** `wfl-each` hosts as designed, by field. Taken from the first card that has entries. */
  repeaters: ReadonlyMap<string, Element>;
}

const BOUND = [
  'wfl-field',
  'wfl-field-src',
  'wfl-field-href',
  'wfl-field-attr',
  'wfl-field-bg',
  'wfl-field-class',
  'wfl-field-style',
  'wfl-field-html',
  'wfl-show-if',
]
  .map((name) => `[${name}]`)
  .join(',');

const URL_ATTRS = ['href', 'src', 'action', 'formaction', 'poster', 'data', 'xlink:href'];
/** Webflow hides elements with these classes; a cloned card may carry them for another item. */
const EMPTY_CLASS = 'w-dyn-bind-empty';
const HIDDEN_CLASS = 'w-condition-invisible';

const addedClasses = new WeakMap<Element, string[]>();

/** Returns `''` for URLs that could run code. */
export function safeUrl(url: string): string {
  // Browsers ignore control characters and spaces when they parse the scheme.
  // eslint-disable-next-line no-control-regex
  const compact = url.replace(/[\u0000- ]/g, '');
  return /^(javascript|vbscript|data:text\/html)/i.test(compact) ? '' : url.trim();
}

/**
 * Resolves `field`, or a template such as `/products/{slug}` or `{city}, {country}`.
 * A template whose placeholders are all empty gives an empty string.
 */
export function resolve(
  spec: string,
  item: Item,
  ctx: Pick<BindContext, 'types' | 'locale'>,
  format: string | null = null,
): string {
  const read = (name: string): string => {
    const field = camelCase(name);
    const value = item[field];
    if (ctx.types[field] === 'date' && typeof value === 'number' && !format) {
      // Attributes get a machine-readable date, text a readable one.
      return format === null
        ? new Date(value).toISOString().slice(0, 10)
        : formatValue(value, 'date', ctx.locale);
    }
    return formatValue(value, format ?? '', ctx.locale);
  };
  if (!spec.includes('{')) return read(spec);
  let filled = false;
  const text = spec.replace(/\{([^{}]+)\}/g, (_, name: string) => {
    const value = read(name);
    filled = filled || value !== '';
    return value;
  });
  return filled ? text : '';
}

/** Splits `name:field, other:field` pairs. Only the first colon separates. */
function pairs(spec: string): Array<[string, string]> {
  return spec.split(',').flatMap((part): Array<[string, string]> => {
    const at = part.indexOf(':');
    return at > 0 ? [[part.slice(0, at).trim(), part.slice(at + 1).trim()]] : [];
  });
}

function fillElement(el: HTMLElement, item: Item, ctx: BindContext): void {
  const has = (name: string) => el.hasAttribute(name);
  const get = (name: string, format: string | null = null) =>
    resolve(attr(el, name), item, ctx, format);

  if (has('wfl-field')) {
    const text = get('wfl-field', attr(el, 'wfl-format'));
    el.textContent = text;
    el.classList.toggle(EMPTY_CLASS, !text);
  }

  if (has('wfl-field-html')) {
    // Explicit opt-in for trusted CMS fields (library-spec §4.2).
    // eslint-disable-next-line no-restricted-properties
    el.innerHTML = get('wfl-field-html');
  }

  if (has('wfl-field-src')) {
    const src = safeUrl(get('wfl-field-src'));
    if (el.tagName === 'IMG') {
      el.setAttribute('loading', 'lazy');
      el.setAttribute('decoding', 'async');
      // Responsive variants belong to the cloned item's image.
      for (const source of Array.from(el.closest('picture')?.querySelectorAll('source') ?? [])) {
        source.remove();
      }
    }
    el.removeAttribute('srcset');
    el.removeAttribute('sizes');
    if (src) el.setAttribute('src', src);
    else el.removeAttribute('src');
    el.classList.toggle(EMPTY_CLASS, !src);
  }

  if (has('wfl-field-href')) {
    const href = safeUrl(get('wfl-field-href'));
    if (href) el.setAttribute('href', href);
    else el.removeAttribute('href');
  }

  if (has('wfl-field-bg')) {
    const url = safeUrl(get('wfl-field-bg'));
    el.style.backgroundImage = url ? `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")` : '';
  }

  if (has('wfl-field-attr')) {
    for (const [name, spec] of pairs(attr(el, 'wfl-field-attr'))) {
      if (/^(on|srcdoc$|style$)/i.test(name)) continue;
      const value = resolve(spec, item, ctx);
      const safe = URL_ATTRS.includes(name.toLowerCase()) ? safeUrl(value) : value;
      if (safe) el.setAttribute(name, safe);
      else el.removeAttribute(name);
    }
  }

  if (has('wfl-field-style')) {
    for (const [name, spec] of pairs(attr(el, 'wfl-field-style'))) {
      el.style.setProperty(name, resolve(spec, item, ctx));
    }
  }

  if (has('wfl-field-class')) {
    el.classList.remove(...(addedClasses.get(el) ?? []));
    const classes = get('wfl-field-class')
      .split(/[\s,]+/)
      .filter((name) => name && !el.classList.contains(name));
    el.classList.add(...classes);
    addedClasses.set(el, classes);
  }

  if (has('wfl-show-if')) {
    const visible = parseCondition(attr(el, 'wfl-show-if'))(item);
    el.classList.remove(HIDDEN_CLASS);
    if (visible) el.style.removeProperty('display');
    else el.style.setProperty('display', 'none', 'important');
  }
}

/** Element whose children are the entries: Webflow's nested items wrapper, or the host itself. */
function entriesOf(host: Element): Element {
  return host.matches('.w-dyn-items') ? host : (host.querySelector('.w-dyn-items') ?? host);
}

/** Keeps the first non-empty version of every `wfl-each` host found in the cards. */
export function collectRepeaters(cards: readonly Element[]): Map<string, Element> {
  const repeaters = new Map<string, Element>();
  for (const card of cards) {
    for (const host of findAll(card, '[wfl-each]')) {
      const field = camelCase(attr(host, 'wfl-each'));
      const first = entriesOf(host).firstElementChild;
      // Webflow renders "No items found" instead of the entries of an empty nested list.
      if (!repeaters.has(field) && first && !first.matches('.w-dyn-empty')) {
        repeaters.set(field, host.cloneNode(true) as Element);
      }
    }
  }
  return repeaters;
}

function fillRepeater(host: HTMLElement, item: Item, ctx: BindContext): void {
  const field = camelCase(attr(host, 'wfl-each'));
  const design = ctx.repeaters.get(field);
  const value = item[field];
  const values: unknown[] = Array.isArray(value) ? value : value ? [value] : [];
  host.style.removeProperty('display');
  if (!values.length) host.style.setProperty('display', 'none', 'important');
  if (!design) return;

  const copy = design.cloneNode(true) as Element;
  const entries = entriesOf(copy);
  const entry = entries.firstElementChild;
  entries.replaceChildren();
  if (entry) {
    for (const each of values) {
      const node = entry.cloneNode(true) as HTMLElement;
      // Inside an entry, `value` is the current value.
      if (findAll(node, BOUND).length) {
        for (const el of findAll(node, BOUND)) {
          fillElement(el, { ...item, value: each }, ctx);
        }
      } else {
        leafOf(node).textContent = formatValue(each, attr(host, 'wfl-format'), ctx.locale);
      }
      entries.append(node);
    }
  }
  host.replaceChildren(...Array.from(copy.childNodes));
}

export function fillCard(card: HTMLElement, item: Item, ctx: BindContext): void {
  const hosts = findAll(card, '[wfl-each]');
  for (const host of hosts) host.replaceChildren();
  for (const el of findAll(card, BOUND)) fillElement(el, item, ctx);
  for (const host of hosts) fillRepeater(host, item, ctx);
}
