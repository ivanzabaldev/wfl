export type FeedErrorCode = 'http' | 'network' | 'timeout' | 'abort';

/** Error raised by the data layer. `code` tells callers whether a retry could help. */
export class FeedError extends Error {
  readonly code: FeedErrorCode;
  readonly url: string;
  readonly status: number | undefined;

  constructor(code: FeedErrorCode, url: string, message: string, status?: number) {
    super(message);
    this.name = 'FeedError';
    this.code = code;
    this.url = url;
    this.status = status;
  }
}

export interface FetchTextOptions {
  /** Per-attempt timeout in ms. Default 10 000. */
  timeout?: number;
  /** Extra attempts after the first failure. Default 1. */
  retries?: number;
  /** Delay before the first retry in ms, doubled on each further retry. Default 500. */
  backoff?: number;
  signal?: AbortSignal | undefined;
  /** Injected for tests. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
}

function abortError(url: string): FeedError {
  return new FeedError('abort', url, `Request aborted: ${url}`);
}

/** Resolves after `ms`, or rejects early when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal, url = ''): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(url));
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(url));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function attempt(
  url: string,
  timeout: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      credentials: 'same-origin',
      // Revalidate with the server: an old copy in the HTTP cache would defeat `maxAge`.
      cache: 'no-cache',
    });
    if (!res.ok) {
      throw new FeedError('http', url, `HTTP ${res.status} for ${url}`, res.status);
    }
    return await res.text();
  } catch (err) {
    if (err instanceof FeedError) throw err;
    if (signal?.aborted) throw abortError(url);
    if (timedOut) throw new FeedError('timeout', url, `Timed out after ${timeout} ms: ${url}`);
    throw new FeedError('network', url, `Network error for ${url}: ${String(err)}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Fetches a URL as text with a per-attempt timeout and retries with exponential backoff. */
export async function fetchText(url: string, options: FetchTextOptions = {}): Promise<string> {
  const { timeout = 10_000, retries = 1, backoff = 500, signal } = options;
  const fetchImpl = options.fetch ?? fetch;

  for (let i = 0; ; i++) {
    if (signal?.aborted) throw abortError(url);
    try {
      return await attempt(url, timeout, fetchImpl, signal);
    } catch (err) {
      const e = err as FeedError;
      // 4xx (except 408/429) will not get better on retry.
      const permanent =
        e.code === 'abort' ||
        (e.code === 'http' &&
          e.status !== undefined &&
          e.status < 500 &&
          e.status !== 408 &&
          e.status !== 429);
      if (permanent || i >= retries) throw e;
      await sleep(backoff * 2 ** i, signal, url);
    }
  }
}
