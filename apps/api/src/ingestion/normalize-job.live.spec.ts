import { GreenhouseAdapter } from '../sources/adapters/greenhouse.adapter.js';
import { normalizeJob } from './normalize-job.js';

// Real Greenhouse answers through the normalizer, only on request:
// LIVE_API=1 pnpm --filter @careeroops/api test normalize-job.live
describe.skipIf(!process.env.LIVE_API)('normalizeJob on real jobs', () => {
  const adapter = new GreenhouseAdapter();

  it('leaves no markup or entities in the text', async () => {
    const jobs = ((await adapter.fetchJobs('stripe')) ?? []).map(normalizeJob);

    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) {
      expect(job.descriptionText).not.toMatch(/<\/?[a-z][^>]*>/i);
      expect(job.descriptionText).not.toMatch(/&(amp|lt|gt|nbsp|quot|#\d+);/i);
      expect(job.descriptionText.length).toBeGreaterThan(100);
    }
  }, 40_000);

  it('gives the same hashes on a second fetch of an unchanged board', async () => {
    const hashes = async () =>
      ((await adapter.fetchJobs('netlify')) ?? [])
        .map(normalizeJob)
        .map((j) => `${j.externalId}:${j.contentHash}`)
        .sort();

    expect(await hashes()).toEqual(await hashes());
  }, 40_000);
});
