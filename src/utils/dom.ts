/** Small DOM helpers. No assumptions about tags, classes or layout. */

export const NATIVE_CONTROL = 'input, select, textarea';

export type NativeControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Trimmed attribute value, `''` when missing. */
export function attr(el: Element, name: string): string {
  return el.getAttribute(name)?.trim() ?? '';
}

/**
 * Like `attr`, for attributes whose value is an optional name. People often write `true` for an
 * attribute that needs no value, so it counts as empty here.
 */
export function optionalName(el: Element, name: string): string {
  const value = attr(el, name);
  return value === 'true' ? '' : value;
}

/** Attribute value from the element or its nearest ancestor that has it, `''` when missing. */
export function inherited(el: Element, name: string): string {
  const owner = el.closest(`[${name}]`);
  return owner ? attr(owner, name) : '';
}

/** `true` when the attribute is present and not `"false"`. Inherited from ancestors. */
export function flag(el: Element, name: string): boolean {
  return !!el.closest(`[${name}]`) && inherited(el, name) !== 'false';
}

/** Like `querySelectorAll`, but `root` itself can match too. */
export function findAll(root: ParentNode, selector: string): HTMLElement[] {
  const found = Array.from(root.querySelectorAll<HTMLElement>(selector));
  if (root instanceof HTMLElement && root.matches(selector)) found.unshift(root);
  return found;
}

export function isNative(el: Element): el is NativeControl {
  return el.matches(NATIVE_CONTROL);
}

/** The element itself or the native control inside it (Webflow wraps inputs in labels). */
export function nativeOf(el: Element): NativeControl | null {
  return isNative(el) ? el : el.querySelector<NativeControl>(NATIVE_CONTROL);
}

const visibility = new WeakMap<HTMLElement, { visible: boolean; display: string }>();

/**
 * Shows or hides an element whatever its CSS says. Designers usually hide "empty" or "loading"
 * elements with a class, so removing the inline style is not always enough to show them:
 * `wfl-display` (default `block`) is then used.
 */
export function setVisible(el: HTMLElement, visible: boolean): void {
  const previous = visibility.get(el);
  if (previous?.visible === visible) return;
  const inline = el.style.getPropertyValue('display');
  const display = previous ? previous.display : inline === 'none' ? '' : inline;
  visibility.set(el, { visible, display });

  if (!visible) {
    el.style.setProperty('display', 'none', 'important');
    return;
  }
  el.style.removeProperty('display');
  if (display) el.style.setProperty('display', display);
  el.hidden = false;
  if (getComputedStyle(el).display === 'none') {
    el.style.setProperty('display', attr(el, 'wfl-display') || 'block', 'important');
  }
}

export function toggleClasses(el: Element, classes: string, on: boolean): void {
  for (const name of classes.split(/\s+/)) if (name) el.classList.toggle(name, on);
}

/** Disables native controls, and marks any other element as disabled. */
export function setDisabled(el: HTMLElement, disabled: boolean): void {
  if ('disabled' in el) (el as HTMLButtonElement).disabled = disabled;
  else if (disabled) el.setAttribute('aria-disabled', 'true');
  else el.removeAttribute('aria-disabled');
}

/** Makes any element (button, link, div...) act as a button, also from the keyboard. */
export function asButton(
  el: HTMLElement,
  signal: AbortSignal | null,
  onPress: (event: Event) => void,
): void {
  const options = signal ? { signal } : {};
  const press = (event: Event) => {
    event.preventDefault();
    if (el.getAttribute('aria-disabled') !== 'true') onPress(event);
  };
  el.addEventListener('click', press, options);
  if (el.matches('button, input, summary')) return;

  if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
  if (!el.matches('a[href]') && !el.hasAttribute('tabindex')) el.tabIndex = 0;
  el.addEventListener(
    'keydown',
    (event) => {
      if (event.target !== el) return;
      // Links already turn Enter into a click.
      if (event.key === ' ' || (event.key === 'Enter' && !el.matches('a[href]'))) press(event);
    },
    options,
  );
}

/** Text of an element on one line, without facet counts and the brackets around them. */
export function textOf(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  const counts = Array.from(copy.querySelectorAll('[wfl-facet-count]'));
  for (const node of counts) node.remove();
  const text = (copy.textContent ?? '').replace(/\s+/g, ' ');
  return (counts.length ? text.replace(/\(\s*\)|\[\s*\]/g, '') : text).trim();
}

/** Deepest first descendant: where the text usually lives in simple markup. */
export function leafOf(el: Element): Element {
  let leaf = el;
  while (leaf.firstElementChild) leaf = leaf.firstElementChild;
  return leaf;
}
