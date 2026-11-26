import { GreenhouseAdapter } from './greenhouse.adapter.js';

// Calls the real Greenhouse API, so it runs only on request:
// LIVE_API=1 pnpm --filter @careeroops/api test greenhouse.adapter.live
describe.skipIf(!process.env.LIVE_API)(
  'GreenhouseAdapter against Greenhouse',
  () => {
    const adapter = new GreenhouseAdapter();

    it('reads a small board', async () => {
      const board = await adapter.getBoard('netlify');
      const jobs = await adapter.fetchJobs('netlify');

      expect(board?.name).toBe('Netlify');
      expect(jobs).toHaveLength(board?.jobCount ?? -1);
      for (const job of jobs ?? []) {
        expect(job.externalId).toMatch(/^\d+$/);
        expect(job.applyUrl).toMatch(/^https:\/\//);
        expect(job.postedAt).toBeInstanceOf(Date);
      }
    });

    it('reads a large board within the timeout', async () => {
      const jobs = await adapter.fetchJobs('databricks');

      expect(jobs?.length).toBeGreaterThan(100);
      expect(new Set(jobs?.map((j) => j.externalId)).size).toBe(jobs?.length);
    }, 40_000);

    it('answers null for a board that does not exist', async () => {
      await expect(adapter.fetchJobs('no-such-board-xyz')).resolves.toBeNull();
    });
  },
);
