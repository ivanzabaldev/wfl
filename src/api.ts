/** Public `window.wfl` API (library-spec §8). */
import { readConfig } from './config';
import { createFeedStore } from './data/feedStore';
import { createInstance, type Instance } from './orchestrator';
import { findAll } from './utils/dom';
import { createLogger } from './utils/debug';

export type { Item } from './data/source';
export type { FilterState, RangeValue } from './engine/types';
export type { Instance, WflEvent, WflEventDetail } from './orchestrator';

export interface WflApi {
  /** All initialised list instances, keyed by `wfl-list` name. */
  readonly instances: Map<string, Instance>;
  /** Returns the instance with the given `wfl-list` name. */
  get(name: string): Instance | undefined;
  /**
   * Initialises every new `[wfl-list]` inside `root` (default: the whole document). Resolves when
   * all of them have rendered or failed. Never rejects. Lists already running are left alone.
   */
  init(root?: ParentNode): Promise<void>;
  /** Library version (SemVer). */
  readonly version: string;
}

declare global {
  interface Window {
    wfl?: WflApi;
  }
}

export const version: string = __WFL_VERSION__;

export function createApi(): WflApi {
  const instances = new Map<string, Instance>();
  const feeds = createFeedStore();
  const log = createLogger('core');

  /** Forgets lists that were removed from the page, so their names can be used again. */
  function prune(): void {
    for (const [name, instance] of instances) {
      if (instance.element.isConnected) continue;
      instance.destroy();
      instances.delete(name);
    }
  }

  async function init(root: ParentNode = document): Promise<void> {
    prune();
    const running = new Set([...instances.values()].map((instance) => instance.element));
    const elements = findAll(root, '[wfl-list]').filter((el) => !running.has(el));
    const solo = document.querySelectorAll('[wfl-list]').length === 1;

    // Names first: elements find their list by name, so every name must be final before any
    // list looks for its controls.
    const taken = new Set(instances.keys());
    const configs = elements.map((element) => {
      const config = readConfig(element);
      const base = config.name || 'list';
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
      if (config.name && name !== base) {
        log.error(`two lists are called "${base}"; the second one is now "${name}"`, element);
      }
      taken.add(name);
      element.setAttribute('wfl-list', name);
      return { element, config: { ...config, name } };
    });

    const starts = configs.map(({ element, config }) => {
      try {
        const { instance, start } = createInstance({ element, config, solo, feeds });
        instances.set(config.name, instance);
        return start();
      } catch (error) {
        log.error(`could not start the list "${config.name}"`, error);
        element.dispatchEvent(new CustomEvent('wfl:error', { detail: { error }, bubbles: true }));
        return Promise.resolve();
      }
    });
    await Promise.all(starts);
  }

  return { instances, get: (name) => instances.get(name), init, version };
}

/** Installs `window.wfl` once. A second copy of the script on the page is ignored. */
export function install(win: Window = window): WflApi {
  if (win.wfl) return win.wfl;
  const api = createApi();
  win.wfl = api;
  const start = () => void api.init();
  if (win.document.readyState === 'loading') {
    win.document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
  return api;
}
