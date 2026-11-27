import { describe, expect, it } from 'vitest';
import { coerce, dedupeById, parseItem, parseItems, toFieldName } from '../../../src/data/parse';
import { parseTypeHints } from '../../../src/data/source';
import { fixture } from '../helpers';

function el(html: string): Element {
  const host = document.createElement('div');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  host.append(...Array.from(doc.body.childNodes));
  return host.firstElementChild as Element;
}

describe('toFieldName', () => {
  it('converts data attribute names to camelCase', () => {
    expect(toFieldName('data-price')).toBe('price');
    expect(toFieldName('data-main-image')).toBe('mainImage');
  });
});

describe('parseTypeHints', () => {
  it('parses field:type pairs and ignores unknown types', () => {
    expect(parseTypeHints(' price:number, date:DATE ,tags:list,x:weird,broken')).toEqual({
      price: 'number',
      date: 'date',
      tags: 'list',
    });
    expect(parseTypeHints(null)).toEqual({});
  });
});

describe('coerce', () => {
  it('numbers', () => {
    expect(coerce('49.9', 'number')).toBe(49.9);
    expect(coerce(' 1,200 ', 'number')).toBe(1200);
    expect(coerce('', 'number')).toBeUndefined();
    expect(coerce('abc', 'number')).toBeUndefined();
  });

  it('dates become timestamps', () => {
    expect(coerce('2026-01-15', 'date')).toBe(Date.parse('2026-01-15'));
    expect(coerce('not a date', 'date')).toBeUndefined();
    expect(coerce('', 'date')).toBeUndefined();
  });

  it('lists', () => {
    expect(coerce('sale, new ,,', 'list')).toEqual(['sale', 'new']);
    expect(coerce('', 'list')).toEqual([]);
  });

  it('booleans', () => {
    expect(coerce('true', 'boolean')).toBe(true);
    expect(coerce('Yes', 'boolean')).toBe(true);
    expect(coerce('false', 'boolean')).toBe(false);
    expect(coerce('', 'boolean')).toBe(false);
  });

  it('text keeps the raw value', () => {
    expect(coerce(' Red Shoe ')).toBe(' Red Shoe ');
  });
});

describe('parseItem', () => {
  it('turns every data-* attribute into a field', () => {
    const item = parseItem(
      el('<div wfl-item data-id="a" data-name="A" data-main-image="x.jpg"></div>'),
    );
    expect(item).toEqual({ id: 'a', name: 'A', mainImage: 'x.jpg' });
  });

  it('skips items without a key', () => {
    expect(parseItem(el('<div wfl-item data-name="A"></div>'))).toBeNull();
    expect(parseItem(el('<div wfl-item data-id="  "></div>'))).toBeNull();
  });

  it('uses a custom key field', () => {
    const item = parseItem(el('<div wfl-item data-slug="s" data-id="ignored"></div>'), {
      key: 'slug',
    });
    expect(item?.id).toBe('s');
  });

  it('collects wfl-ref spans into arrays and merges with list values', () => {
    const item = parseItem(
      el(
        '<div wfl-item data-id="a" data-tags="x, y"><span wfl-ref="tags" data-value="y"></span><span wfl-ref="tags" data-value="z"></span><span wfl-ref="colors">Red</span><span wfl-ref="colors" data-value=""></span></div>',
      ),
      { types: { tags: 'list' } },
    );
    expect(item?.tags).toEqual(['x', 'y', 'z']);
    expect(item?.colors).toEqual(['Red']);
  });
});

describe('parseItems on a feed fixture', () => {
  const doc = new DOMParser().parseFromString(fixture('products-1.html'), 'text/html');
  const items = parseItems(doc, {
    types: { price: 'number', date: 'date', tags: 'list' },
  });

  it('reads all items in document order', () => {
    expect(items.map((i) => i.id)).toEqual(['red-shoe', 'blue-bag']);
  });

  it('applies type hints and multi-ref spans', () => {
    expect(items[1]).toMatchObject({
      id: 'blue-bag',
      name: 'Blue Bag',
      price: 1200,
      date: Date.parse('2026-02-01'),
      tags: ['new'],
      colors: ['blue', 'navy'],
      url: '/products/blue-bag',
    });
  });
});

describe('dedupeById', () => {
  it('keeps the first occurrence and order', () => {
    const out = dedupeById([{ id: 'a', v: 1 }, { id: 'b' }, { id: 'a', v: 2 }]);
    expect(out).toEqual([{ id: 'a', v: 1 }, { id: 'b' }]);
  });
});
