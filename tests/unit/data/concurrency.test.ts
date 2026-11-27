import { describe, expect, it } from 'vitest';
import { pMap } from '../../../src/data/concurrency';

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('pMap', () => {
  it('keeps input order regardless of completion order', async () => {
    const out = await pMap(
      [30, 10, 20],
      async (ms, i) => {
        await tick(ms);
        return i;
      },
      3,
    );
    expect(out).toEqual([0, 1, 2]);
  });

  it('never exceeds the limit', async () => {
    let inFlight = 0;
    let max = 0;
    await pMap(
      Array.from({ length: 12 }, (_, i) => i),
      async () => {
        inFlight++;
        max = Math.max(max, inFlight);
        await tick(1);
        inFlight--;
      },
      5,
    );
    expect(max).toBe(5);
  });

  it('handles empty input and odd limits', async () => {
    expect(await pMap([], async () => 1, 5)).toEqual([]);
    expect(await pMap([1, 2], async (x) => x * 2, 0)).toEqual([2, 4]);
  });

  it('rejects on the first failure and stops starting new work', async () => {
    const started: number[] = [];
    await expect(
      pMap(
        [0, 1, 2, 3, 4],
        async (x) => {
          started.push(x);
          await tick(1);
          if (x === 0) throw new Error('boom');
          return x;
        },
        1,
      ),
    ).rejects.toThrow('boom');
    expect(started).toEqual([0]);
  });
});
