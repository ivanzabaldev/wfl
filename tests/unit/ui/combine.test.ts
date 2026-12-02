import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi, type Instance, type WflApi } from '../../../src/api';
import { combine } from '../../../src/data/combine';

/** Several feeds or Collection Lists merged into one list. */

let api: WflApi;
let feeds: Record<string, string> = {};

beforeEach(() => {
  history.replaceState(null, '', '/');
  localStorage.clear();
  api = createApi();
  feeds = {
    '/feeds/posts': feedItem('a', 'post') + feedItem('same', 'post'),
    '/feeds/cases': feedItem('same', 'case') + feedItem('c', 'case'),
  };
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
/** Cards in the first Collection List, as `TAG:id`. */
const merged = () =>
  Array.from(($$('.w-dyn-items')[0] as HTMLElement).children).map(
    (el) => `${el.tagName}:${(el as HTMLElement).dataset.id}`,
  );

function feedItem(id: string, type: string): string {
  return `<div wfl-item data-id="${id}" data-type="${type}" data-name="${type} ${id}"></div>`;
}

function collection(type: string, ids: string[], tag: string): string {
  const cards = ids
    .map(
      (id) =>
        `<${tag} class="w-dyn-item" data-id="${id}" data-type="${type}">` +
        `<span wfl-field="name">${type} ${id}</span></${tag}>`,
    )
    .join('');
  return (
    `<div class="w-dyn-list"><div class="w-dyn-items">${cards}</div>` +
    '<div class="w-pagination-wrapper"><a class="w-pagination-next" href="?x_page=2">Next</a></div></div>'
  );
}

function stubFeeds() {
  const fetchMock = vi.fn(async (url: string | URL) => {
    const body = feeds[new URL(String(url), location.href).pathname];
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function setup(html: string): Promise<Instance> {
  document.body.innerHTML = html;
  await api.init();
  return api.get('all') as Instance;
}

describe('combined feeds', () => {
  it('merges feeds in order, keeps colliding ids apart and each card design', async () => {
    const fetchMock = stubFeeds();
    const instance = await setup(
      '<div wfl-list="all" wfl-feed="/feeds/posts, /feeds/cases">' +
        collection('post', ['a'], 'article') +
        collection('case', ['same'], 'section') +
        '</div><input type="checkbox" wfl-filter="type" value="case">',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(instance.items.map((i) => i.id)).toEqual(['a', 'same', 'same~2', 'c']);
    expect(merged()).toEqual(['ARTICLE:a', 'ARTICLE:same', 'SECTION:same~2', 'SECTION:c']);
    expect($$('.w-dyn-items')[1]?.children).toHaveLength(0);
    expect($$('.w-pagination-wrapper').every((el) => el.style.display === 'none')).toBe(true);

    ($('input') as HTMLInputElement).click();
    await frame();
    expect(merged()).toEqual(['SECTION:same~2', 'SECTION:c']);
    expect($('section[data-id="same~2"] span').textContent).toBe('case same');
  });

  it('keeps every native list when one feed fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    feeds = { '/feeds/posts': feedItem('a', 'post') };
    stubFeeds();
    await setup(
      '<div wfl-list="all" wfl-feed="/feeds/posts, /feeds/cases">' +
        collection('post', ['a'], 'article') +
        collection('case', ['same'], 'section') +
        '</div>',
    );
    expect($$('.w-dyn-items').map((el) => el.children.length)).toEqual([1, 1]);
    expect($('[wfl-list]').getAttribute('wfl-state')).toContain('error');
  });

  it('uses external templates for feeds without a Collection List of their own', async () => {
    stubFeeds();
    const instance = await setup(
      '<div wfl-list="all" wfl-feed="/feeds/posts,/feeds/cases">' +
        collection('post', ['a'], 'article') +
        '</div><template wfl-template="all"><section class="w-dyn-item"><b wfl-field="name"></b></section></template>',
    );
    expect(instance.items).toHaveLength(4);
    expect(merged()).toEqual(['ARTICLE:a', 'ARTICLE:same', 'SECTION:same~2', 'SECTION:c']);
  });

  it('refresh() reloads every feed', async () => {
    const fetchMock = stubFeeds();
    const instance = await setup(
      '<div wfl-list="all" wfl-feed="/feeds/posts, /feeds/cases">' +
        collection('post', ['a'], 'article') +
        collection('case', ['same'], 'section') +
        '</div>',
    );
    feeds['/feeds/cases'] = feedItem('d', 'case');
    await instance.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await frame();
    expect(merged()).toEqual(['ARTICLE:a', 'ARTICLE:same', 'SECTION:d']);
  });
});

describe('combined Collection Lists without a feed', () => {
  it('merges the cards of every list and hides their empty states', async () => {
    const instance = await setup(
      '<div wfl-list="all">' +
        collection('post', ['a', 'b'], 'article') +
        collection('case', ['a'], 'section') +
        '<div class="w-dyn-empty">No items found.</div></div>',
    );
    expect(instance.items.map((i) => `${i.id}:${i.type}`)).toEqual([
      'a:post',
      'b:post',
      'a~2:case',
    ]);
    expect($('.w-dyn-empty').style.display).toBe('none');
    instance.setSort('type:asc');
    await frame();
    expect(merged()).toEqual(['SECTION:a~2', 'ARTICLE:a', 'ARTICLE:b']);
    expect(shown()).toEqual(['a~2', 'a', 'b']);
  });

  it('ignores Collection Lists nested inside cards', async () => {
    const instance = await setup(
      '<div wfl-list="all"><div class="w-dyn-list"><div class="w-dyn-items">' +
        '<div class="w-dyn-item" data-id="a"><div class="w-dyn-list"><div class="w-dyn-items">' +
        '<div class="w-dyn-item">tag</div></div></div></div>' +
        '<div class="w-dyn-item" data-id="b"></div></div></div></div>',
    );
    expect(instance.items.map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('combine()', () => {
  it('renames ids taken by earlier sources and maps the ids of later cards', () => {
    const result = combine([
      [{ id: 'x' }, { id: 'x~2' }],
      [{ id: 'x' }, { id: 'y' }],
      [{ id: 'x' }],
    ]);
    expect(result.items.map((i) => i.id)).toEqual(['x', 'x~2', 'x~3', 'y', 'x~4']);
    expect([...result.sourceOf.values()]).toEqual([0, 0, 1, 1, 2]);
    expect(result.idFor(1, 'x')).toBe('x~3');
    expect(result.idFor(1, 'y')).toBe('y');
    expect(result.idFor(0, 'gone')).toBe('gone');
    expect(result.idFor(2, 'gone')).toBe('gone~3');
  });
});
