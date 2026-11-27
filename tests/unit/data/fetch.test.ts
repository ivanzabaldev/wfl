import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedError, fetchText } from '../../../src/data/fetch';
import { mockFetch } from '../helpers';

const URL_A = 'https://site.test/a';

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchText', () => {
  it('returns the body', async () => {
    const m = mockFetch({ [URL_A]: 'hello' });
    await expect(fetchText(URL_A, { fetch: m.fetch })).resolves.toBe('hello');
  });

  it('retries once on a 5xx, then succeeds', async () => {
    const m = mockFetch({ [URL_A]: 'ok' }, { [URL_A]: 1 });
    await expect(fetchText(URL_A, { fetch: m.fetch, backoff: 1 })).resolves.toBe('ok');
    expect(m.calls).toHaveLength(2);
  });

  it('gives up after the retry', async () => {
    const m = mockFetch({ [URL_A]: 'ok' }, { [URL_A]: 2 });
    const err = await fetchText(URL_A, { fetch: m.fetch, backoff: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeedError);
    expect((err as FeedError).code).toBe('http');
    expect((err as FeedError).status).toBe(503);
    expect(m.calls).toHaveLength(2);
  });

  it('does not retry a 404', async () => {
    const m = mockFetch({});
    await expect(fetchText(URL_A, { fetch: m.fetch, backoff: 1 })).rejects.toMatchObject({
      code: 'http',
      status: 404,
    });
    expect(m.calls).toHaveLength(1);
  });

  it('maps network errors and retries them', async () => {
    const impl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      fetchText(URL_A, { fetch: impl as unknown as typeof fetch, backoff: 1 }),
    ).rejects.toMatchObject({ code: 'network' });
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('times out each attempt and backs off before the retry', async () => {
    vi.useFakeTimers();
    const hang = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const p = fetchText(URL_A, {
      fetch: hang as unknown as typeof fetch,
      timeout: 10_000,
      backoff: 500,
    });
    const settled = p.catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(hang).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(hang).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(hang).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await settled).toMatchObject({ code: 'timeout' });
  });

  it('stops immediately when the caller aborts', async () => {
    const controller = new AbortController();
    const hang = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const p = fetchText(URL_A, {
      fetch: hang as unknown as typeof fetch,
      signal: controller.signal,
    });
    controller.abort();
    await expect(p).rejects.toMatchObject({ code: 'abort' });
    expect(hang).toHaveBeenCalledTimes(1);
  });
});
