import { PersonioAdapter } from './personio.adapter.js';
import { TeamtailorAdapter } from './teamtailor.adapter.js';
import { WorkableAdapter } from './workable.adapter.js';

// Calls the real Personio, Teamtailor and Workable feeds, so it runs only on
// request: LIVE_API=1 pnpm --filter @careeroops/api test eu-ats.adapter.live
// Boards of companies that have listed jobs for a long time; one that
// closes its board fails here first.
describe.skipIf(!process.env.LIVE_API)(
  'Personio, Teamtailor and Workable against their feeds',
  () => {
    // Personio's own subdomain is a sandbox of test postings with no career
    // page, so a customer's board
    it('Personio: reads a customer board', async () => {
      const adapter = new PersonioAdapter();
      const board = await adapter.getBoard('ottonova');
      const jobs = await adapter.fetchJobs('ottonova');

      expect(board?.name).toBe('ottonova');
      expect(jobs?.length).toBe(board?.jobCount);
      for (const job of jobs ?? []) {
        expect(job.applyUrl).toMatch(
          /^https:\/\/ottonova\.jobs\.personio\.de\/job\/\d+$/,
        );
        expect(job.postedAt).toBeInstanceOf(Date);
        expect(job.contentHtml.length).toBeGreaterThan(0);
      }
    }, 40_000);

    it('Teamtailor: reads its own career site', async () => {
      const adapter = new TeamtailorAdapter();
      const board = await adapter.getBoard('career');
      const jobs = await adapter.fetchJobs('career');

      expect(board?.name).toBe('Teamtailor');
      expect(jobs?.length).toBeGreaterThan(0);
      for (const job of jobs ?? []) {
        expect(job.applyUrl).toMatch(/^https:\/\/career\.teamtailor\.com\//);
        expect(job.contentHtml.length).toBeGreaterThan(0);
      }
    }, 40_000);

    it('Workable: reads an account with its text', async () => {
      const adapter = new WorkableAdapter();
      const board = await adapter.getBoard('skroutz');
      const jobs = await adapter.fetchJobs('skroutz');

      expect(board?.name).toMatch(/Skroutz/);
      expect(jobs?.length).toBe(board?.jobCount);
      for (const job of jobs ?? []) {
        expect(job.applyUrl).toMatch(/^https:\/\/apply\.workable\.com\/j\//);
        expect(job.contentHtml.length).toBeGreaterThan(0);
      }
    }, 40_000);

    it('all answer null for a board that does not exist', async () => {
      for (const adapter of [
        new PersonioAdapter(),
        new TeamtailorAdapter(),
        new WorkableAdapter(),
      ]) {
        await expect(
          adapter.fetchJobs('no-such-board-xyz9'),
        ).resolves.toBeNull();
      }
    }, 40_000);
  },
);
