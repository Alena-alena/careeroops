import { AshbyAdapter } from './ashby.adapter.js';
import { LeverAdapter } from './lever.adapter.js';

// Calls the real Lever and Ashby APIs, so it runs only on request:
// LIVE_API=1 pnpm --filter @careeroops/api test lever-ashby.adapter.live
describe.skipIf(!process.env.LIVE_API)(
  'Lever and Ashby against their APIs',
  () => {
    it('Lever: reads a board with its real company name', async () => {
      const adapter = new LeverAdapter();
      const board = await adapter.getBoard('palantir');
      const jobs = await adapter.fetchJobs('palantir');

      expect(board?.name).toBe('Palantir Technologies');
      expect(jobs?.length).toBeGreaterThan(50);
      for (const job of jobs ?? []) {
        expect(job.applyUrl).toMatch(/^https:\/\/jobs\.lever\.co\//);
        expect(job.postedAt).toBeInstanceOf(Date);
        expect(job.contentHtml.length).toBeGreaterThan(0);
      }
    }, 40_000);

    it('Ashby: reads a board with its real company name', async () => {
      const adapter = new AshbyAdapter();
      const board = await adapter.getBoard('linear');
      const jobs = await adapter.fetchJobs('linear');

      expect(board?.name).toBe('Linear');
      expect(jobs?.length).toBe(board?.jobCount);
      for (const job of jobs ?? []) {
        expect(job.applyUrl).toMatch(/^https:\/\/jobs\.ashbyhq\.com\//);
        expect(job.contentHtml.length).toBeGreaterThan(0);
      }
    }, 40_000);

    it('both answer null for a board that does not exist', async () => {
      await expect(
        new LeverAdapter().fetchJobs('no-such-board-xyz'),
      ).resolves.toBeNull();
      await expect(
        new AshbyAdapter().fetchJobs('no-such-board-xyz'),
      ).resolves.toBeNull();
    });
  },
);
