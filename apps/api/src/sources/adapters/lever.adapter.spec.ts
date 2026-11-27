import { Logger } from '@nestjs/common';
import { LeverAdapter } from './lever.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const html = (body: string) => new Response(body, { status: 200 });

// Shaped like a real answer of api.lever.co/v0/postings/leverdemo
const posting = (overrides: Record<string, unknown> = {}) => ({
  id: 'ad208490-4052-4f91-a57e-433f2d1e484b',
  text: 'Customer Success Manager',
  hostedUrl:
    'https://jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b',
  createdAt: 1788199939703,
  categories: {
    location: 'Atlanta, Georgia',
    allLocations: ['Atlanta, Georgia'],
  },
  description: '<div>Join a scaling team</div>',
  lists: [{ text: 'Skill Set:', content: '<li>3+ years</li>' }],
  additional: '<div>Benefits</div>',
  ...overrides,
});

describe('LeverAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new LeverAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('getBoard', () => {
    it('takes the company name from the board page title', async () => {
      fetch.mockImplementation(async (url) =>
        (url as string).startsWith('https://api.lever.co')
          ? json([posting(), posting({ id: 'b' })])
          : html('<html><title>Palantir Technologies</title></html>'),
      );

      await expect(adapter.getBoard('palantir')).resolves.toEqual({
        name: 'Palantir Technologies',
        jobCount: 2,
      });
    });

    it('falls back to the board ID when the page does not answer', async () => {
      fetch.mockImplementation(async (url) => {
        if ((url as string).startsWith('https://api.lever.co')) return json([]);
        throw new TypeError('fetch failed');
      });

      await expect(adapter.getBoard('quanta-ledger')).resolves.toEqual({
        name: 'Quanta Ledger',
        jobCount: 0,
      });
    });

    it('answers null for a site Lever does not know', async () => {
      fetch.mockResolvedValue(
        json({ ok: false, error: 'Document not found' }, 404),
      );
      await expect(adapter.getBoard('typo')).resolves.toBeNull();
      // No page request for a board that doesn't exist
      expect(fetch).toHaveBeenCalledOnce();
    });
  });

  describe('fetchJobs', () => {
    it('maps a posting and puts its sections back in reading order', async () => {
      fetch.mockResolvedValue(json([posting()]));

      const [job] = (await adapter.fetchJobs('leverdemo')) ?? [];

      expect(job).toEqual({
        externalId: 'ad208490-4052-4f91-a57e-433f2d1e484b',
        title: 'Customer Success Manager',
        applyUrl:
          'https://jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b',
        locationRaw: 'Atlanta, Georgia',
        postedAt: new Date(1788199939703),
        contentHtml:
          '<div>Join a scaling team</div>\n<h3>Skill Set:</h3><ul><li>3+ years</li></ul>\n<div>Benefits</div>',
      });
    });

    it('adds the work mode to the place, and escapes section headings', async () => {
      fetch.mockResolvedValue(
        json([
          posting({
            workplaceType: 'hybrid',
            lists: [{ text: 'R&D <tools>', content: '<li>Go</li>' }],
          }),
        ]),
      );
      const [job] = (await adapter.fetchJobs('x')) ?? [];
      expect(job.locationRaw).toBe('Atlanta, Georgia (Hybrid)');
      expect(job.contentHtml).toContain('<h3>R&amp;D &lt;tools&gt;</h3>');
    });

    it('lists every location of a posting', async () => {
      fetch.mockResolvedValue(
        json([
          posting({
            categories: {
              location: 'Berlin',
              allLocations: ['Berlin', 'Remote'],
            },
          }),
        ]),
      );
      const [job] = (await adapter.fetchJobs('x')) ?? [];
      expect(job.locationRaw).toBe('Berlin / Remote');
    });

    it('skips a posting of unexpected shape and keeps the rest', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      fetch.mockResolvedValue(json([posting(), { id: 1 }]));
      await expect(adapter.fetchJobs('x')).resolves.toHaveLength(1);
    });

    it('fails instead of answering an empty list when no posting can be read', async () => {
      fetch.mockResolvedValue(json([{ id: 1 }, { id: 2 }]));
      await expect(adapter.fetchJobs('x')).rejects.toBeInstanceOf(
        BoardUnavailableError,
      );
    });

    it('answers null for a site Lever does not know', async () => {
      fetch.mockResolvedValue(json({ ok: false }, 404));
      await expect(adapter.fetchJobs('typo')).resolves.toBeNull();
    });
  });
});
