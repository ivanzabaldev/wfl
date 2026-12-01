import { describe, expect, it } from 'vitest';
import type { Item } from '../../../src/data/source';
import { collectRepeaters, fillCard, safeUrl } from '../../../src/ui/bind';

function card(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild as HTMLElement;
}

function fill(html: string, item: Partial<Item>, designs: HTMLElement[] = []): HTMLElement {
  const el = card(html);
  fillCard(
    el,
    { id: 'x', ...item },
    { types: { date: 'date' }, locale: 'en-US', repeaters: collectRepeaters([el, ...designs]) },
  );
  return el;
}

describe('safeUrl', () => {
  it.each(['javascript:alert(1)', ' JaVa\nScript:x', 'vbscript:x', 'data:text/html,x'])(
    'blocks %j',
    (url) => expect(safeUrl(url)).toBe(''),
  );
  it.each(['/a', 'https://x.test', 'mailto:a@b.test', 'data:image/png;base64,x', '#top'])(
    'allows %j',
    (url) => expect(safeUrl(url)).toBe(url),
  );
});

describe('fillCard', () => {
  it('sets text (never HTML), formats it and toggles the Webflow empty class', () => {
    const html =
      '<div><i wfl-field="name"></i><b wfl-field="price" wfl-format="currency:USD"></b><u class="w-dyn-bind-empty" wfl-field="date"></u><s wfl-field="missing">old</s></div>';
    const el = fill(html, { name: '<img src=x>', price: 10, date: Date.parse('2026-01-02') });
    expect(el.querySelector('i')?.textContent).toBe('<img src=x>');
    expect(el.querySelector('i')?.children).toHaveLength(0);
    expect(el.querySelector('b')?.textContent).toBe('$10');
    expect(el.querySelector('u')?.textContent).toBe('Jan 2, 2026');
    expect(el.querySelector('u')?.className).toBe('');
    expect(el.querySelector('s')?.textContent).toBe('');
    expect(el.querySelector('s')?.className).toBe('w-dyn-bind-empty');
  });

  it('supports the card root, templates and kebab-case names', () => {
    const el = fill('<a wfl-field-href="/p/{slug}"><i wfl-field="{first-name} {last}"></i></a>', {
      slug: 'shoe',
      firstName: 'Ann',
      last: 'Lee',
    });
    expect(el.getAttribute('href')).toBe('/p/shoe');
    expect(el.textContent).toBe('Ann Lee');
    expect(fill('<a href="/old" wfl-field-href="/p/{slug}"></a>', {}).hasAttribute('href')).toBe(
      false,
    );
  });

  it('replaces images without keeping the old responsive sources', () => {
    const el = fill(
      '<picture><source srcset="old"><img src="old" srcset="old" sizes="1px" wfl-field-src="image" wfl-field-attr="alt:name"></picture>',
      { image: '/new.jpg', name: 'New' },
    );
    expect(el.innerHTML).not.toContain('old');
    const img = el.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/new.jpg');
    expect(img?.getAttribute('alt')).toBe('New');
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.getAttribute('decoding')).toBe('async');
  });

  it('binds attributes but refuses code and unsafe URLs', () => {
    const el = fill(
      '<a wfl-field-attr="data-x:name, onclick:name, srcdoc:name, href:bad, datetime:date"></a>',
      { name: 'n', bad: 'javascript:alert(1)', date: Date.parse('2026-01-02') },
    );
    expect(el.getAttribute('data-x')).toBe('n');
    expect(el.getAttribute('datetime')).toBe('2026-01-02');
    for (const name of ['onclick', 'srcdoc', 'href']) expect(el.hasAttribute(name)).toBe(false);
  });

  it('binds backgrounds, CSS variables and classes', () => {
    const el = card(
      '<div class="card" wfl-field-bg="image" wfl-field-style="--c:color" wfl-field-class="kind"></div>',
    );
    const ctx = { types: {}, locale: undefined, repeaters: new Map<string, Element>() };
    fillCard(el, { id: '1', image: '/a"b".jpg', color: 'red', kind: 'card big' }, ctx);
    expect(el.style.backgroundImage).toContain('/a%22b%22.jpg');
    expect(el.style.getPropertyValue('--c')).toBe('red');
    expect(el.className).toBe('card big');
    fillCard(el, { id: '2', kind: 'small' }, ctx);
    expect(el.className).toBe('card small');
  });

  it('shows and hides, undoing conditional visibility of the cloned item', () => {
    const html =
      '<div><i class="w-condition-invisible" wfl-show-if="featured"></i><b wfl-show-if="!featured"></b></div>';
    const el = fill(html, { featured: true });
    expect(el.querySelector('i')?.className).toBe('');
    expect(el.querySelector('i')?.style.display).toBe('');
    expect(el.querySelector('b')?.style.display).toBe('none');
  });

  it('repeats entries of a list field', () => {
    const el = fill('<ul wfl-each="tags"><li><em>old</em></li><li>x</li></ul>', {
      tags: ['new', 'sale'],
    });
    expect(el.innerHTML).toBe('<li><em>new</em></li><li><em>sale</em></li>');
    expect(fill('<ul wfl-each="tags"><li>old</li></ul>', { tags: [] }).style.display).toBe('none');
  });

  it('fills Webflow nested lists, even when the cloned card had none', () => {
    const design = card(
      '<div><div wfl-each="colors" class="w-dyn-list"><div class="w-dyn-items"><a class="w-dyn-item" wfl-field="value" wfl-field-style="--c:value">x</a></div></div></div>',
    );
    const el = fill(
      '<div><div wfl-each="colors" class="w-dyn-list"><div class="w-dyn-empty">None</div></div></div>',
      { colors: ['red', 'blue'] },
      [design],
    );
    const entries = Array.from(el.querySelectorAll<HTMLElement>('.w-dyn-items > .w-dyn-item'));
    expect(entries.map((e) => e.textContent)).toEqual(['red', 'blue']);
    expect(entries[1]?.style.getPropertyValue('--c')).toBe('blue');
    expect(el.textContent).not.toContain('None');
  });

  it('injects HTML only with the explicit opt-in', () => {
    const el = fill('<div wfl-field-html="body"></div>', { body: '<b>Hi</b>' });
    expect(el.querySelector('b')?.textContent).toBe('Hi');
  });
});
