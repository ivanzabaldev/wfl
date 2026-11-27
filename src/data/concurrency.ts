/**
 * Maps `input` through async `fn` with at most `limit` calls in flight.
 * Results keep input order. Rejects on the first failure and stops starting new calls.
 */
export function pMap<T, R>(
  input: readonly T[],
  fn: (value: T, index: number) => Promise<R>,
  limit: number,
): Promise<R[]> {
  const results = new Array<R>(input.length);
  if (input.length === 0) return Promise.resolve(results);
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, input.length));

  return new Promise((resolve, reject) => {
    let next = 0;
    let done = 0;
    let failed = false;

    const run = (): void => {
      if (failed || next >= input.length) return;
      const index = next++;
      fn(input[index] as T, index).then(
        (value) => {
          results[index] = value;
          done++;
          if (done === input.length) resolve(results);
          else run();
        },
        (err: unknown) => {
          failed = true;
          reject(err);
        },
      );
    };

    for (let i = 0; i < workers; i++) run();
  });
}
