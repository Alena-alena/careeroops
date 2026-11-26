import { mapLimit } from './map-limit.js';

describe('mapLimit', () => {
  it('keeps the order of the items', async () => {
    // Later items finish first
    const out = await mapLimit([30, 10, 20], 3, async (ms, i) => {
      await new Promise((r) => setTimeout(r, ms));
      return i;
    });
    expect(out).toEqual([0, 1, 2]);
  });

  it('never runs more than `limit` calls at once', async () => {
    let running = 0;
    let peak = 0;
    await mapLimit(Array.from({ length: 12 }), 5, async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
    });
    expect(peak).toBe(5);
  });

  it('rejects on a failure and starts no new calls after it', async () => {
    const fn = vi.fn(async (n: number) => {
      if (n === 0) throw new Error('boom');
      await new Promise((r) => setTimeout(r, 5));
    });

    await expect(mapLimit([0, 1, 2, 3, 4], 1, fn)).rejects.toThrow('boom');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list for no items', async () => {
    await expect(mapLimit([], 5, async () => 1)).resolves.toEqual([]);
  });
});
