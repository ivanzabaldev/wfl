/** Reads the attributes of a `[wfl-list]` element into a typed config. */
import { parseMaxAge } from './data/cache';
import { camelCase, parseTypeHints, type TypeHints } from './data/source';
import { normalizeSort } from './engine/sort';
import { attr, optionalName } from './utils/dom';

export type Mode = 'all' | 'more' | 'infinite' | 'pages';

export interface ListConfig {
  name: string;
  /** Feed page URLs, merged in this order. Empty: the items are the cards already on the page. */
  feeds: string[];
  key: string;
  mode: Mode;
  /** `null`: use the number of cards rendered by Webflow. */
  pageSize: number | null;
  sort: string;
  types: TypeHints;
  /** Fixed condition applied before filtering (see `utils/condition.ts`). */
  where: string;
  url: boolean;
  cache: boolean;
  maxAge: number;
  locale: string | undefined;
  /** Webflow modules to re-initialise after new cards are inserted. */
  reinit: string[];
  /** Scroll to the list after a page change (`pages` mode). */
  scroll: boolean;
  /** How far before the end `infinite` mode loads the next batch, in px. */
  infiniteMargin: number;
}

const MODES: readonly string[] = ['all', 'more', 'infinite', 'pages'];

export function positiveInt(value: string): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** A locale the browser accepts, or `undefined` (its default) so `Intl` never throws. */
function safeLocale(value: string): string | undefined {
  try {
    return value ? Intl.getCanonicalLocales(value)[0] : undefined;
  } catch {
    return undefined;
  }
}

export function readConfig(el: Element): ListConfig {
  const mode = attr(el, 'wfl-mode').toLowerCase();
  const reinit = el.hasAttribute('wfl-reinit') ? attr(el, 'wfl-reinit') : 'ix2';
  const margin = Number(attr(el, 'wfl-infinite-margin') || 300);
  return {
    name: optionalName(el, 'wfl-list'),
    feeds: attr(el, 'wfl-feed')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean),
    key: camelCase(attr(el, 'wfl-key')) || 'id',
    mode: MODES.includes(mode) ? (mode as Mode) : 'all',
    pageSize: positiveInt(attr(el, 'wfl-page-size')),
    sort: normalizeSort(attr(el, 'wfl-sort')),
    types: parseTypeHints(attr(el, 'wfl-types')),
    where: attr(el, 'wfl-where'),
    url: attr(el, 'wfl-url') !== 'false',
    cache: attr(el, 'wfl-cache') !== 'false',
    maxAge: parseMaxAge(attr(el, 'wfl-cache-max-age')),
    locale: safeLocale(attr(el, 'wfl-locale') || attr(document.documentElement, 'lang')),
    reinit: reinit
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name && name !== 'none' && name !== 'false'),
    scroll: attr(el, 'wfl-scroll') !== 'false',
    infiniteMargin: Number.isFinite(margin) ? margin : 300,
  };
}
