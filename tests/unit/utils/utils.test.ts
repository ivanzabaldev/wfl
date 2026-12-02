import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../../../src/config';
import { parseCondition } from '../../../src/utils/condition';
import { asButton, setVisible, textOf } from '../../../src/utils/dom';
import { formatValue } from '../../../src/utils/format';
import { pageWindow } from '../../../src/ui/pagination';
import { reinitWebflow } from '../../../src/webflow/reinit';

afterEach(() => {
  document.body.replaceChildren();
});

describe('parseCondition', () => {
  const item = {
    id: 'x',
    featured: true,
    sold: 'false',
    category: 'Shoes',
    tags: ['new', 'sale'],
    mainImage: '',
  };
  it.each([
    ['featured', true],
    ['!featured', false],
    ['sold', false],
    ['main-image', false],
    ['category=shoes', true],
    ['category=bags|shoes', true],
    ['category!=shoes', false],
    ['tags=sale', true],
    ['tags!=sale', false],
    ['main-image=', true],
    ['featured, category=bags', false],
    ['id!=x', false],
    ['', true],
  ])('%j -> %s', (spec, expected) => {
    expect(parseCondition(spec)(item)).toBe(expected);
  });
});

describe('formatValue', () => {
  const day = Date.parse('2026-03-05');
  it.each([
    [1234.5, 'number', '1,234.5'],
    [1234.5, 'number:2', '1,234.50'],
    ['49.9', 'currency:USD', '$49.90'],
    [50, 'currency:usd', '$50'],
    [day, 'date', 'Mar 5, 2026'],
    [day, 'date:long', 'March 5, 2026'],
    ['2026-03-05', 'date:DD.MM.YYYY', '05.03.2026'],
    [day, 'date:D MMMM YY', '5 March 26'],
    [['a', 'b'], '', 'a, b'],
    [['a', 'b'], 'join: / ', 'a / b'],
    ['abc', 'number', 'abc'],
    ['abc', 'date', 'abc'],
    [5, 'currency:nope', '5'],
    [0, '', '0'],
    [undefined, 'number', ''],
  ])('%j as %j -> %j', (value, format, expected) => {
    expect(formatValue(value, format, 'en-US')).toBe(expected);
  });
});

describe('pageWindow', () => {
  it.each([
    [1, 1, '1'],
    [1, 5, '1 2 … 5'],
    [3, 5, '1 2 3 4 5'],
    [5, 10, '1 … 4 5 6 … 10'],
    [10, 10, '1 … 9 10'],
  ])('page %i of %i -> %s', (page, pages, expected) => {
    expect(
      pageWindow(page, pages)
        .map((n) => n ?? '…')
        .join(' '),
    ).toBe(expected);
  });
});

describe('readConfig', () => {
  const read = (html: string) => {
    document.body.innerHTML = html;
    return readConfig(document.body.firstElementChild as Element);
  };

  it('has safe defaults', () => {
    expect(read('<div wfl-list></div>')).toMatchObject({
      name: '',
      feeds: [],
      key: 'id',
      mode: 'all',
      pageSize: null,
      url: true,
      cache: true,
      maxAge: 600_000,
      reinit: ['ix2'],
    });
  });

  it('reads attributes and ignores invalid ones', () => {
    expect(
      read(`<div wfl-list="p" wfl-feed="/f" wfl-mode="MORE" wfl-page-size="6" wfl-sort="price"
        wfl-cache-max-age="5" wfl-cache="false" wfl-url="false" wfl-reinit="none"></div>`),
    ).toMatchObject({
      feeds: ['/f'],
      mode: 'more',
      pageSize: 6,
      sort: 'price:asc',
      maxAge: 300_000,
      cache: false,
      url: false,
      reinit: [],
    });
    expect(
      read('<div wfl-list wfl-mode="x" wfl-page-size="-1" wfl-locale="not a locale"></div>'),
    ).toMatchObject({ mode: 'all', pageSize: null, locale: undefined });
  });
});

describe('setVisible', () => {
  it('shows elements hidden by a class, using wfl-display', () => {
    document.body.innerHTML =
      '<style>.hide { display: none }</style><p class="hide" wfl-display="flex"></p>';
    const el = document.querySelector('p') as HTMLElement;
    setVisible(el, true);
    expect(getComputedStyle(el).display).toBe('flex');
    setVisible(el, false);
    expect(getComputedStyle(el).display).toBe('none');
  });

  it('restores an inline display value', () => {
    document.body.innerHTML = '<p style="display: grid"></p>';
    const el = document.querySelector('p') as HTMLElement;
    setVisible(el, false);
    setVisible(el, true);
    expect(el.style.display).toBe('grid');
  });
});

describe('textOf', () => {
  it('leaves out facet counts and the brackets around them', () => {
    document.body.innerHTML =
      '<p>Shoes\n (<i wfl-facet-count>12</i>)</p><p>Bags [ <i wfl-facet-count>3</i> ]</p><p>f()</p>';
    expect(Array.from(document.querySelectorAll('p'), textOf)).toEqual(['Shoes', 'Bags', 'f()']);
  });
});

describe('asButton', () => {
  it('makes any element usable with the keyboard and respects aria-disabled', () => {
    document.body.innerHTML = '<div></div>';
    const el = document.querySelector('div') as HTMLElement;
    const onPress = vi.fn();
    asButton(el, null, onPress);
    expect(el.getAttribute('role')).toBe('button');
    expect(el.tabIndex).toBe(0);
    el.click();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(onPress).toHaveBeenCalledTimes(3);
    el.setAttribute('aria-disabled', 'true');
    el.click();
    expect(onPress).toHaveBeenCalledTimes(3);
  });
});

describe('reinitWebflow', () => {
  const run = (webflow: unknown, modules: string[], onError = vi.fn()) => {
    reinitWebflow(modules, onError, { Webflow: webflow } as unknown as Window);
    return onError;
  };

  it('restarts IX2 and restores its event state', () => {
    const dispatch = vi.fn();
    const ix2 = {
      init: vi.fn(),
      store: { getState: () => ({ ixSession: { eventState: { e1: { on: true } } } }), dispatch },
      actions: { eventStateChanged: (key: string, value: unknown) => ({ key, value }) },
    };
    run({ require: (name: string) => (name === 'ix2' ? ix2 : undefined) }, ['ix2', 'slider']);
    expect(ix2.init).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ key: 'e1', value: { on: true } });
  });

  it('re-inits other modules even if one fails', () => {
    const slider = { ready: vi.fn(), redraw: vi.fn() };
    const error = new Error('boom');
    const onError = run(
      {
        require: (name: string) => {
          if (name === 'tabs') throw error;
          return slider;
        },
      },
      ['tabs', 'slider'],
    );
    expect(onError).toHaveBeenCalledWith(error);
    expect(slider.ready).toHaveBeenCalledTimes(1);
    expect(slider.redraw).toHaveBeenCalledTimes(1);
  });

  it('does nothing without Webflow and waits when it has not loaded', () => {
    run(undefined, ['ix2']);
    const push = vi.fn();
    run({ push }, ['ix2']);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
