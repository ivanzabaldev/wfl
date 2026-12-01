/** Debug mode: `?wfl-debug=1` or `localStorage.wflDebug = 1`. */
export function isDebug(): boolean {
  try {
    return (
      new URLSearchParams(location.search).get('wfl-debug') === '1' ||
      localStorage.getItem('wflDebug') === '1'
    );
  } catch {
    return false;
  }
}

export interface Logger {
  readonly enabled: boolean;
  /** Configuration hint. Shown once, in debug mode only. */
  hint(message: string): void;
  /** Duration since `start`, in debug mode only. */
  time(label: string, start: number): void;
  /** Real failure. Always shown. */
  error(message: string, error: unknown): void;
}

export function createLogger(name: string, enabled = isDebug()): Logger {
  const seen = new Set<string>();
  const prefix = `[wfl:${name}]`;
  return {
    enabled,
    hint(message) {
      if (!enabled || seen.has(message)) return;
      seen.add(message);
      console.warn(prefix, message);
    },
    time(label, start) {
      if (enabled) console.info(prefix, `${label}: ${(performance.now() - start).toFixed(1)} ms`);
    },
    error: (message, error) => console.warn(prefix, message, error),
  };
}
