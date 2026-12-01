/** Re-initialises Webflow's own components after new cards were inserted. */

interface WebflowModule {
  init?: () => void;
  ready?: () => void;
  redraw?: () => void;
  store?: {
    getState(): { ixSession?: { eventState?: Record<string, unknown> } };
    dispatch(action: unknown): void;
  };
  actions?: { eventStateChanged?: (key: string, value: unknown) => unknown };
}

export interface WebflowGlobal {
  require?: (name: string) => WebflowModule | undefined;
  push?: (callback: () => void) => unknown;
}

declare global {
  interface Window {
    Webflow?: WebflowGlobal;
  }
}

function reinitInteractions(ix2: WebflowModule): void {
  if (!ix2.init) return;
  // `init()` restarts the engine. Restoring its event state keeps finished interactions from
  // playing again on cards that were already visible.
  const events = { ...ix2.store?.getState().ixSession?.eventState };
  ix2.init();
  const restore = ix2.actions?.eventStateChanged;
  if (!restore) return;
  for (const [key, value] of Object.entries(events)) ix2.store?.dispatch(restore(key, value));
}

export function reinitWebflow(
  modules: Iterable<string>,
  onError: (error: unknown) => void,
  win: Window = window,
): void {
  const webflow = win.Webflow;
  if (!webflow) return;

  const run = () => {
    for (const name of modules) {
      try {
        const module = win.Webflow?.require?.(name);
        if (!module) continue;
        if (name === 'ix2') reinitInteractions(module);
        else {
          module.ready?.();
          module.redraw?.();
        }
      } catch (error) {
        onError(error);
      }
    }
  };

  if (webflow.require) run();
  // webflow.js has not run yet: its queue calls us once it is ready.
  else webflow.push?.(run);
}

const queued = new Set<string>();

/** Batches requests, so several lists rendering together cause one re-initialisation. */
export function scheduleReinit(
  modules: readonly string[],
  onError: (error: unknown) => void,
): void {
  if (!modules.length) return;
  const first = queued.size === 0;
  for (const name of modules) queued.add(name);
  if (!first) return;
  requestAnimationFrame(() => {
    const names = [...queued];
    queued.clear();
    reinitWebflow(names, onError);
  });
}
