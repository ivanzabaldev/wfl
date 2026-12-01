import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi, type Instance, type WflApi } from '../../../src/api';

/** Full pipeline in a DOM, mostly on lists without a feed (items come from the cards). */

let api: WflApi;

beforeEach(() => {
  history.replaceState(null, '', '/');
  localStorage.clear();
  api = createApi();
});

afterEach(() => {
  for (const instance of api.instances.values()) instance.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
const $ = (selector: string) => document.querySelector(selector) as HTMLElement;
const $$ = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));
const shown = () => $$('.w-dyn-item').map((el) => el.dataset.id);
const CARDS = [
  ['a', 'shoes', 10],
  ['b', 'shoes', 20],
  ['c', 'bags', 30],
  ['d', 'hats', 40],
]
  .map(
    ([id, category, price]) =>
      `<div class="w-dyn-item" data-id="${id}" data-category="${category}" data-price="${price}"><h3 wfl-field="name">Item ${id}</h3></div>`,
  )
  .join('');
const list = (attrs = '', name = 'products', cards = CARDS) =>
  `<div wfl-list="${name}" ${attrs}><div class="w-dyn-items">${cards}</div></div>`;

async function setup(html: string, name = 'products'): Promise<Instance> {
  document.body.innerHTML = html;
  await api.init();
  return api.get(name) as Instance;
}

describe('a list without a feed', () => {
  it('filters the cards on the page, including text read from them', async () => {
    const instance = await setup(list() + '<input wfl-search="name">');
    expect(instance.items).toHaveLength(4);
    const first = $('[data-id="c"]');
    instance.setSearch('item c');
    await frame();
    expect(shown()).toEqual(['c']);
    expect($('[data-id="c"]')).toBe(first);
    instance.clear();
    await frame();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('works without data-id and without Webflow classes', async () => {
    const instance = await setup(
      '<ul wfl-list="products"><li><b wfl-field="name">One</b></li><li wfl-static>promo</li><li><b wfl-field="name">Two</b></li></ul>',
    );
    expect(instance.items.map((i) => i.name)).toEqual(['One', 'Two']);
  });

  it('keeps static tiles at their position', async () => {
    const instance = await setup(
      list('', 'products', CARDS.replace('<div class="w-dyn-item" data-id="c"', '<p>promo</p>$&')),
    );
    const order = () =>
      Array.from($('.w-dyn-items').children).map((el) => (el as HTMLElement).dataset.id ?? '*');
    expect(order()).toEqual(['a', 'b', '*', 'c', 'd']);
    instance.setSort('price:desc');
    await frame();
    expect(order()).toEqual(['d', 'c', '*', 'b', 'a']);
    instance.setSearch('nothing');
    await frame();
    expect(order()).toEqual([]);
  });

  it('applies wfl-where before everything else', async () => {
    const instance = await setup(list('wfl-where="category=shoes, id!=a"'));
    expect(instance.items.map((i) => i.id)).toEqual(['b']);
  });
});

describe('controls', () => {
  it('binds Webflow checkboxes wrapped in labels and keeps the visual class in sync', async () => {
    const instance = await setup(
      list() +
        `<form wfl-filters="products">
          <label class="w-checkbox" wfl-filter="category">
            <div class="w-checkbox-input w-checkbox-input--inputType-custom"></div>
            <input type="checkbox" style="opacity:0"><span class="w-form-label">Shoes</span>
            <span wfl-facet-count>0</span>
          </label>
        </form>`,
    );
    const input = $('input') as HTMLInputElement;
    const visual = $('.w-checkbox-input');
    // Webflow toggles the class itself on user changes.
    input.addEventListener('change', () => visual.classList.toggle('w--redirected-checked'));
    const check = () => visual.classList.contains('w--redirected-checked');

    input.click();
    await frame();
    expect(instance.state.values).toEqual({ category: ['Shoes'] });
    expect(shown()).toEqual(['a', 'b']);
    expect(check()).toBe(true);
    expect($('[wfl-facet-count]').textContent).toBe('2');
    expect($('label').classList.contains('is-wfl-active')).toBe(true);

    instance.clear();
    await frame();
    expect(input.checked).toBe(false);
    expect(check()).toBe(false);
    input.click();
    await frame();
    expect(check()).toBe(true);
  });

  it('accepts wfl-filter on a group, and divs as single-choice pills with "All"', async () => {
    const instance = await setup(
      list() +
        `<div wfl-filters="products" wfl-active-class="on"><div wfl-filter="category" wfl-single>
          <div wfl-value="*">All</div><div wfl-value="shoes">Shoes</div><div wfl-value="bags">Bags</div>
        </div></div>`,
    );
    const pill = (value: string) => $(`[wfl-value="${value}"]`);
    expect(pill('*').className).toBe('on');
    pill('shoes').click();
    await frame();
    pill('bags').click();
    await frame();
    expect(instance.state.values.category).toEqual(['bags']);
    expect(pill('bags').className).toBe('on');
    expect(pill('bags').getAttribute('aria-pressed')).toBe('true');
    expect(pill('*').className).toBe('');
    pill('*').click();
    await frame();
    expect(shown()).toHaveLength(4);
    expect(pill('*').className).toBe('on');
  });

  it('keeps several copies of a filter in sync (sidebar and mobile drawer)', async () => {
    await setup(
      list() +
        `<div wfl-filters="products"><input type="checkbox" id="one" wfl-filter="category" value="shoes"></div>
         <div wfl-filters="products"><select wfl-filter="category"><option value="">All</option><option value="shoes">Shoes</option></select></div>`,
    );
    $('#one').click();
    await frame();
    expect(($('select') as HTMLSelectElement).value).toBe('shoes');
    const select = $('select') as HTMLSelectElement;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    await frame();
    expect(($('#one') as HTMLInputElement).checked).toBe(false);
  });

  it('supports from/to controls on one field and min/max ranges', async () => {
    const instance = await setup(
      list() +
        `<input id="from" wfl-filter="price" wfl-op="gte"><input id="to" wfl-filter="price" wfl-op="lte">
         <div wfl-range="price"><input id="max" wfl-range-max type="number"></div>`,
    );
    const type = (id: string, value: string) => {
      const input = $(id) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    };
    type('#from', '20');
    type('#to', '30');
    expect(instance.results.map((i) => i.id)).toEqual(['b', 'c']);
    type('#max', '20');
    expect(instance.results.map((i) => i.id)).toEqual(['b']);
    await frame();
    expect(location.search).toBe('?price:gte=20&price:lte=30&price=-20');
  });

  it('debounces typing, and applies pending text before other changes', async () => {
    const instance = await setup(list() + '<input wfl-search><button wfl-clear>x</button>');
    const onChange = vi.fn();
    instance.on('change', onChange);
    const input = $('input') as HTMLInputElement;
    input.value = 'item';
    input.dispatchEvent(new Event('input'));
    input.value = 'item a';
    input.dispatchEvent(new Event('input'));
    expect(onChange).not.toHaveBeenCalled();
    $('[wfl-clear]').click();
    await frame();
    expect(instance.state.search).toBe('');
    expect(input.value).toBe('');
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(instance.state.search).toBe('');
  });

  it('uses checked, selected and wfl-default as the initial state', async () => {
    const instance = await setup(
      list() +
        `<input type="checkbox" wfl-filter="category" value="shoes" checked>
         <div wfl-filter="category" wfl-value="bags" wfl-default>Bags</div>`,
    );
    expect(shown()).toEqual(['a', 'b', 'c']);
    expect(location.search).toBe('');
    instance.clear();
    expect(location.search).toBe('?category=');
  });

  it('sorts with selects, buttons and toggling headers', async () => {
    const instance = await setup(
      list('wfl-sort="price:desc"') +
        `<select wfl-sort-control><option value="">Default</option><option value="price:asc">Cheapest</option></select>
         <span wfl-selected="sort">Sort by</span><button wfl-sort-value="price">Price</button>`,
    );
    expect(shown()).toEqual(['d', 'c', 'b', 'a']);
    const button = $('button');
    expect(button.getAttribute('wfl-sort-dir')).toBe('desc');
    button.click();
    await frame();
    expect(instance.state.sort).toBe('price:asc');
    expect(($('select') as HTMLSelectElement).value).toBe('price:asc');
    expect($('[wfl-selected]').textContent).toBe('Cheapest');
    button.click();
    await frame();
    expect(instance.state.sort).toBe('price:desc');
    expect($('[wfl-selected]').textContent).toBe('Sort by');
  });

  it('treats "true" as "no value" in attributes with an optional name', async () => {
    const instance = await setup(
      list('', 'true') +
        `<div wfl-filters="true"><input wfl-search="true"><button wfl-clear="true">x</button></div>
         <b wfl-count="true"></b>`,
      'list',
    );
    instance.setSearch('item d');
    await frame();
    expect($('b').textContent).toBe('1');
    expect(($('input') as HTMLInputElement).value).toBe('item d');
    $('button').click();
    await frame();
    expect($('b').textContent).toBe('4');
  });

  it('blocks form submission before any other handler', async () => {
    await setup(list() + '<form wfl-filters="products"><input wfl-search></form>');
    const webflow = vi.fn();
    document.addEventListener('submit', webflow);
    const event = new Event('submit', { bubbles: true, cancelable: true });
    $('form').dispatchEvent(event);
    document.removeEventListener('submit', webflow);
    expect(event.defaultPrevented).toBe(true);
    expect(webflow).not.toHaveBeenCalled();
  });

  it('hides or disables empty options, but never a selected one', async () => {
    const instance = await setup(
      list() +
        `<div wfl-filters="products" wfl-hide-empty>
          <label><input type="checkbox" wfl-filter="category" value="shoes">Shoes</label>
          <label><input type="checkbox" wfl-filter="category" value="none">None</label></div>
         <div wfl-filters="products" wfl-disable-empty><button wfl-filter="category" wfl-value="bags">Bags</button></div>`,
    );
    const labels = $$('label');
    expect(labels.map((l) => l.style.display)).toEqual(['', 'none']);
    instance.setRange('price', { min: '35' });
    await frame();
    expect(labels.map((l) => l.style.display)).toEqual(['none', 'none']);
    expect(($('button') as HTMLButtonElement).disabled).toBe(true);
    instance.setFilter('category', ['shoes']);
    await frame();
    expect(labels.map((l) => l.style.display)).toEqual(['', 'none']);
  });

  it('generates options from the data, and restores them from the URL', async () => {
    history.replaceState(null, '', '/?category=bags');
    await setup(
      list() +
        `<div wfl-filters="products"><div wfl-options="category">
          <label for="opt"><input id="opt" type="checkbox"><span class="w-form-label">Example</span></label>
        </div><select wfl-options="category"><option value="">All</option></select></div>`,
    );
    expect($$('label').map((l) => l.textContent)).toEqual(['bags', 'hats', 'shoes']);
    expect(new Set($$('label input').map((i) => i.id)).size).toBe(3);
    expect(($('select') as HTMLSelectElement).value).toBe('bags');
    expect($$('label input').map((i) => (i as HTMLInputElement).checked)).toEqual([
      true,
      false,
      false,
    ]);
    expect(shown()).toEqual(['c']);
    $$('label input')[2]?.click();
    await frame();
    expect(shown()).toEqual(['a', 'b', 'c']);
  });

  it('fits auto range inputs to the data; a slider at its end means no limit', async () => {
    const instance = await setup(
      list('wfl-types="price:number"') +
        `<div wfl-range="price" wfl-range-auto><input type="range" wfl-range-max></div>
         <span wfl-range-output="price:max" wfl-format="currency:USD"></span>`,
    );
    const slider = $('input') as HTMLInputElement;
    expect([slider.min, slider.max, slider.value]).toEqual(['10', '40', '40']);
    expect($('span').textContent).toContain('40');
    const move = (value: string) => {
      slider.value = value;
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
    };
    move('20');
    expect(instance.results).toHaveLength(2);
    move('40');
    expect(instance.state.ranges.price).toEqual({});
  });
});

describe('output elements', () => {
  it('updates counters, status elements and tags', async () => {
    const instance = await setup(
      list('wfl-mode="more" wfl-page-size="2"') +
        `<p><b wfl-count="to"></b> of <b wfl-count></b> / <b wfl-count="total"></b></p>
         <div wfl-empty>Nothing</div><div wfl-loading>...</div><i wfl-visible="filtered">Clear</i>
         <button wfl-more>More</button>
         <div wfl-active-tags><em>Active:</em><span wfl-tag-template><b wfl-tag-label></b><a wfl-tag-remove>x</a></span><u>end</u></div>
         <label><input type="checkbox" wfl-filter="category" value="shoes">Nice shoes</label>`,
    );
    const display = (selector: string) => $(selector).style.display;
    expect($('p').textContent).toBe('2 of 4 / 4');
    expect($('[wfl-count=""]').getAttribute('aria-live')).toBe('polite');
    expect(display('[wfl-empty]')).toBe('none');
    expect(display('[wfl-loading]')).toBe('none');
    expect(display('[wfl-visible]')).toBe('none');
    expect(display('[wfl-active-tags]')).toBe('none');

    $('[wfl-more]').click();
    await frame();
    expect(shown()).toHaveLength(4);
    expect(display('[wfl-more]')).toBe('none');
    expect(document.activeElement).toBe($('[data-id="c"]'));
    expect(location.search).toBe('?page=2');

    $('label').querySelector('input')?.click();
    instance.setRange('price', { max: '15' });
    await frame();
    expect($('[wfl-active-tags]').textContent).toBe('Active:Nice shoesx≤ 15xend');
    expect(display('[wfl-visible]')).toBe('');
    expect($('[wfl-list]').getAttribute('wfl-state')).toBe('filtered ready results');
    $('[wfl-tag-remove]').click();
    await frame();
    expect(instance.state.values.category).toEqual([]);

    instance.setSearch('zzz');
    await frame();
    expect(display('[wfl-empty]')).toBe('');
  });

  it('renders numbered pages and moves focus to the list', async () => {
    const instance = await setup(
      list('wfl-mode="pages" wfl-page-size="1"') +
        `<nav wfl-pagination><a href="#" wfl-page-prev>Prev</a>
          <div wfl-page-numbers><a href="#" class="num"><span>1</span></a></div>
          <a href="#" wfl-page-next>Next</a></nav>`,
    );
    expect($('[wfl-page-numbers]').textContent).toBe('1234');
    expect($('[wfl-page-prev]').getAttribute('aria-disabled')).toBe('true');
    $('[wfl-page-next]').click();
    await frame();
    expect(shown()).toEqual(['b']);
    expect(document.activeElement).toBe($('[data-id="b"]'));
    expect($('[aria-current="page"]').textContent).toBe('2');
    $$('.num').pop()?.click();
    await frame();
    expect(location.search).toBe('?page=4');
    expect($('[wfl-page-next]').getAttribute('aria-disabled')).toBe('true');
    instance.setSearch('item d');
    await frame();
    expect($('nav').style.display).toBe('none');
    instance.goTo(99);
    expect(instance.state.page).toBe(1);
  });
});

describe('URL, events and the API', () => {
  it('restores the state on load and on Back', async () => {
    history.replaceState(null, '', '/?category=shoes&utm=1#top');
    const instance = await setup(
      list() + '<input type="checkbox" wfl-filter="category" value="shoes">',
    );
    expect(shown()).toEqual(['a', 'b']);
    expect(($('input') as HTMLInputElement).checked).toBe(true);
    instance.clear();
    expect(location.search + location.hash).toBe('?utm=1#top');

    history.replaceState(null, '', '/?category=shoes');
    window.dispatchEvent(new Event('popstate'));
    await frame();
    expect(shown()).toEqual(['a', 'b']);
  });

  it('leaves the URL alone with wfl-url="false"', async () => {
    const instance = await setup(list('wfl-url="false"'));
    instance.setSort('price:desc');
    expect(location.search).toBe('');
  });

  it('separates several lists and reports duplicate names', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await setup(
      list('', 'one') +
        list('', 'one') +
        '<input id="x" wfl-for="one" wfl-search><b id="y" wfl-count></b>',
    );
    expect([...api.instances.keys()]).toEqual(['one', 'one-2']);
    expect(warn).toHaveBeenCalledTimes(1);
    api.get('one')?.setSearch('item a');
    expect(location.search).toBe('?one.q=item%20a');
    expect(api.get('one-2')?.results).toHaveLength(4);
    await frame();
    expect($('#y').textContent).toBe('');
  });

  it('emits events, calls late ready listeners and survives a failing one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onReady = vi.fn();
    document.addEventListener('wfl:ready', onReady, { once: true });
    const instance = await setup(list());
    expect(onReady).toHaveBeenCalledTimes(1);
    const late = vi.fn();
    instance.on('ready', late);
    await frame();
    expect(late).toHaveBeenCalledWith({ instance });

    const onRender = vi.fn();
    instance.on('render', () => {
      throw new Error('user code');
    });
    const off = instance.on('render', onRender);
    instance.setSearch('item d');
    await frame();
    expect(onRender.mock.calls[0]?.[0]).toMatchObject({ added: [], instance });
    expect((onRender.mock.calls[0]?.[0] as { removed: unknown[] }).removed).toHaveLength(3);
    off();
    instance.clear();
    await frame();
    expect(onRender).toHaveBeenCalledTimes(1);
  });

  it('filters by a field that has no control, and returns copies of the state', async () => {
    const instance = await setup(list());
    instance.setFilter('category', ['hats']);
    expect(instance.results.map((i) => i.id)).toEqual(['d']);
    instance.state.values.category = [];
    expect(instance.state.values.category).toEqual(['hats']);
  });

  it('does not start a list twice and reuses the names of removed lists', async () => {
    const first = await setup(list());
    await api.init();
    expect(api.get('products')).toBe(first);
    document.body.innerHTML = list();
    await api.init();
    expect([...api.instances.keys()]).toEqual(['products']);
    expect(api.get('products')).not.toBe(first);
  });
});

describe('a list with a feed', () => {
  const feedItem = (id: string, name: string) =>
    `<div wfl-item data-id="${id}" data-name="${name}" data-url="/p/${id}"></div>`;
  const cards =
    '<div class="w-dyn-item" data-id="a"><a class="w--current" href="/p/a" wfl-field-href="url" wfl-field="name">Server A</a></div>';
  const feedList = (attrs = '') => list(`wfl-feed="/feed" ${attrs}`, 'products', cards);
  let body = '';

  function stubFetch() {
    const fetchMock = vi.fn(async () => new Response(body));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  beforeEach(() => {
    body = feedItem('b', 'Feed B') + feedItem('a', 'Feed A');
  });

  it('reuses server cards, clones the rest and follows the feed order', async () => {
    stubFetch();
    document.body.innerHTML = feedList();
    const server = $('[data-id="a"]');
    await api.init();
    expect(shown()).toEqual(['b', 'a']);
    expect($('[data-id="a"]')).toBe(server);
    expect(server.textContent).toBe('Server A');
    const link = $('[data-id="b"] a');
    expect(link.outerHTML).toContain('href="/p/b"');
    expect(link.textContent).toBe('Feed B');
    expect(link.className).toBe('');
  });

  it('shares one request between lists with different types and caches raw values', async () => {
    const fetchMock = stubFetch();
    await setup(
      feedList() + list('wfl-feed="/feed" wfl-types="name:list"', 'second', cards),
      'second',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(api.get('products')?.items[0]?.name).toBe('Feed B');
    expect(api.get('second')?.items[0]?.name).toEqual(['Feed B']);

    api = createApi();
    await setup(feedList());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refresh() bypasses the cache and updates changed, new and removed cards', async () => {
    stubFetch();
    const instance = await setup(feedList());
    body = feedItem('a', 'New A') + feedItem('c', 'Feed C');
    await instance.refresh();
    expect(shown()).toEqual(['a', 'c']);
    expect($('[data-id="a"]').textContent).toBe('New A');
  });

  it('shows stale data first, then re-renders with fresh data', async () => {
    stubFetch();
    await setup(feedList('wfl-cache-max-age="0"'));
    api = createApi();
    body = feedItem('z', 'Fresh');
    const instance = await setup(feedList('wfl-cache-max-age="0"'));
    expect(shown()).toEqual(['b', 'a']);
    await vi.waitFor(() => expect(shown()).toEqual(['z']));
    expect(instance.items).toHaveLength(1);
  });

  it('keeps the native list usable when the feed fails, and can recover', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    const onError = vi.fn();
    document.addEventListener('wfl:error', onError, { once: true });
    const instance = await setup(
      feedList() +
        '<div wfl-filters="products"><input wfl-search></div><p wfl-error>Oops</p><p wfl-loading></p>' +
        '<div class="w-pagination-wrapper"><a class="w-pagination-next" href="?x_page=2" wfl-more>Next</a></div>',
    );
    expect(onError).toHaveBeenCalledTimes(1);
    expect($('[data-id="a"]').textContent).toBe('Server A');
    expect($('[wfl-error]').style.display).toBe('');
    expect($('[wfl-loading]').style.display).toBe('none');
    expect($('[wfl-filters]').hasAttribute('aria-busy')).toBe(false);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    $('[wfl-more]').dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);

    stubFetch();
    await instance.refresh();
    expect(shown()).toEqual(['b', 'a']);
    expect(($('input') as HTMLInputElement).disabled).toBe(false);
    expect($('[wfl-error]').style.display).toBe('none');
  });

  it('reports an empty list without a template, and uses an external template', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFetch();
    const empty =
      '<div wfl-list="products" wfl-feed="/feed"><div class="w-dyn-items"></div>' +
      '<div class="w-pagination-wrapper"><a class="w-pagination-next" href="?x=2">Next</a></div></div>';
    const onReady = vi.fn();
    document.addEventListener('wfl:ready', onReady, { once: true });
    await setup(empty);
    expect(warn.mock.calls.flat().map(String).join()).toContain('no card to clone');
    expect(onReady).not.toHaveBeenCalled();
    expect($('[wfl-list]').getAttribute('wfl-state')).toContain('error');
    expect($('.w-pagination-wrapper').style.display).toBe('');

    api = createApi();
    await setup(
      empty +
        '<template wfl-template="products"><article class="w-dyn-item"><h2 wfl-field="name"></h2></article></template>',
    );
    expect(shown()).toEqual(['b', 'a']);
    expect($('article').textContent).toBe('Feed B');
  });

  it('disables controls while loading and hides unfiltered cards for filtered links', async () => {
    let respond: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(() => new Promise((resolve) => (respond = resolve)));
    vi.stubGlobal('fetch', fetchMock);
    history.replaceState(null, '', '/?q=feed');
    document.body.innerHTML = feedList() + '<input wfl-search><button disabled wfl-clear></button>';
    const done = api.init();
    const input = $('input') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.value).toBe('feed');
    expect($('.w-dyn-items').style.visibility).toBe('hidden');
    expect($('[wfl-list]').getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    respond(new Response(body));
    await done;
    expect(input.disabled).toBe(false);
    expect(($('button') as HTMLButtonElement).disabled).toBe(true);
    expect($('.w-dyn-items').style.visibility).toBe('');
    expect($('[wfl-list]').hasAttribute('aria-busy')).toBe(false);
  });

  it('explains configuration mistakes in debug mode only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    stubFetch();
    const html = feedList() + '<input type="checkbox" wfl-filter="catgory" value="x">';
    await setup(html);
    expect(warn).not.toHaveBeenCalled();
    localStorage.setItem('wflDebug', '1');
    api = createApi();
    await setup(html);
    expect(warn.mock.calls.flat()).toContain('filter field "catgory" not found in items');
  });
});
