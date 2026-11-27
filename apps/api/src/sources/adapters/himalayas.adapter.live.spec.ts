import { HimalayasAdapter, MAX_SEARCH_JOBS } from './himalayas.adapter.js';

// Calls the real Himalayas API, so it runs only on request:
// LIVE_API=1 pnpm --filter @careeroops/api test himalayas.adapter.live
describe.skipIf(!process.env.LIVE_API)('Himalayas against its API', () => {
  it('reads a narrow search: Himalayas apply links and real employers', async () => {
    const adapter = new HimalayasAdapter();
    const search = 'q=applied ai engineer&country=PL';
    const board = await adapter.getBoard(search);
    expect(board?.jobCount).toBeLessThanOrEqual(MAX_SEARCH_JOBS);

    const jobs = await adapter.fetchJobs(search);
    expect(jobs?.length).toBeGreaterThan(0);
    for (const job of jobs ?? []) {
      expect(job.applyUrl).toMatch(/^https:\/\/himalayas\.app\//);
      expect(job.externalId).toMatch(/^https:\/\/himalayas\.app\/companies\//);
      expect(job.companyName).toBeTruthy();
      expect(job.locationRaw).toMatch(/^Remote · /);
    }
  }, 60_000);
});
