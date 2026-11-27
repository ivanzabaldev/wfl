/**
 * Public `window.wfl` API.
 *
 * Milestone 1 scaffold: the object has its final shape; instance creation and the init pipeline
 * arrive in later milestones (see docs/planning/library-spec.md §11).
 */

/** Placeholder until the orchestrator defines the real instance type (milestone 4+). */
export type Instance = Record<string, unknown>;

export interface WflApi {
  /** All initialised list instances, keyed by `wfl-list` name. */
  readonly instances: Map<string, Instance>;
  /** Returns the instance with the given `wfl-list` name. */
  get(name: string): Instance | undefined;
  /** Initialises every `[wfl-list]` inside `root` (default: the whole document). */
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
  return {
    instances,
    get: (name) => instances.get(name),
    init: async () => {
      // Filled in by the orchestrator in later milestones.
    },
    version,
  };
}

/** Installs `window.wfl` once. A second copy of the script on the page is ignored. */
export function install(win: Window = window): WflApi {
  if (win.wfl) return win.wfl;
  const api = createApi();
  win.wfl = api;
  return api;
}
