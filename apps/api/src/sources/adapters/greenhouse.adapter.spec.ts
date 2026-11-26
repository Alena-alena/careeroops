import { Logger } from '@nestjs/common';
import { GreenhouseAdapter } from './greenhouse.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const job = (overrides: Record<string, unknown> = {}) => ({
  id: 8861222002,
  title: 'Senior Engineer  ',
  absolute_url: 'https://job-boards.greenhouse.io/netlify/jobs/8861222002',
  location: { name: 'Remote' },
  first_published: '2026-10-02T19:35:48-04:00',
  updated_at: '2026-11-18T11:27:16-05:00',
  content: '&lt;p&gt;About the team&lt;/p&gt;',
  ...overrides,
});

describe('GreenhouseAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new GreenhouseAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('getBoard', () => {
    it('returns the board name and job count', async () => {
      fetch.mockImplementation(async (url) =>
        (url as string).endsWith('/jobs')
          ? json({ jobs: [{}, {}, {}] })
          : json({ name: 'Netlify' }),
      );

      await expect(adapter.getBoard('netlify')).resolves.toEqual({
        name: 'Netlify',
        jobCount: 3,
      });
    });

    it('does not ask for jobs once the board is a 404', async () => {
      fetch.mockResolvedValueOnce(json({ status: 404 }, 404));

      await expect(adapter.getBoard('typo')).resolves.toBeNull();
      expect(fetch).toHaveBeenCalledOnce();
    });
  });

  describe('fetchJobs', () => {
    it('asks for the jobs with their content and maps them', async () => {
      fetch.mockResolvedValue(json({ jobs: [job()] }));

      await expect(adapter.fetchJobs('netlify')).resolves.toEqual([
        {
          externalId: '8861222002',
          title: 'Senior Engineer  ',
          applyUrl: 'https://job-boards.greenhouse.io/netlify/jobs/8861222002',
          locationRaw: 'Remote',
          postedAt: new Date('2026-10-02T23:35:48Z'),
          contentHtml: '&lt;p&gt;About the team&lt;/p&gt;',
        },
      ]);
      expect(fetch).toHaveBeenCalledWith(
        'https://boards-api.greenhouse.io/v1/boards/netlify/jobs?content=true',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    it('falls back to updated_at and allows a missing location and content', async () => {
      fetch.mockResolvedValue(
        json({
          jobs: [job({ first_published: null, location: null, content: null })],
        }),
      );

      const [mapped] = (await adapter.fetchJobs('netlify')) ?? [];
      expect(mapped).toMatchObject({
        locationRaw: null,
        postedAt: new Date('2026-11-18T16:27:16Z'),
        contentHtml: '',
      });
    });

    it('skips a job of unexpected shape and keeps the rest', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      fetch.mockResolvedValue(
        json({ jobs: [job(), job({ id: 'not-a-number' }), job({ id: 2 })] }),
      );

      const jobs = await adapter.fetchJobs('netlify');
      expect(jobs?.map((j) => j.externalId)).toEqual(['8861222002', '2']);
      expect(warn).toHaveBeenCalledWith(
        'netlify: skipped 1 jobs of unexpected shape',
      );
    });

    it('returns null for a board that does not exist', async () => {
      fetch.mockResolvedValue(json({ status: 404 }, 404));

      await expect(adapter.fetchJobs('typo')).resolves.toBeNull();
    });

    it('keeps one job per id when the board lists a job twice', async () => {
      fetch.mockResolvedValue(json({ jobs: [job(), job({ title: 'Copy' })] }));

      const jobs = await adapter.fetchJobs('netlify');
      expect(jobs).toHaveLength(1);
      expect(jobs?.[0].title).toBe('Senior Engineer  ');
    });

    it('throws BoardUnavailableError when no job has the expected shape', async () => {
      // As if Greenhouse renamed absolute_url: an empty list here would make
      // the sync close every job of the company
      fetch.mockResolvedValue(
        json({ jobs: [job({ absolute_url: undefined }), job({ id: 'x' })] }),
      );

      await expect(adapter.fetchJobs('netlify')).rejects.toThrow(
        'netlify: none of 2 jobs has the expected shape',
      );
    });

    it('returns an empty list for a board with no open jobs', async () => {
      fetch.mockResolvedValue(json({ jobs: [] }));

      await expect(adapter.fetchJobs('netlify')).resolves.toEqual([]);
    });

    it.each([
      ['a 5xx', () => json({}, 503)],
      ['an HTML page', () => new Response('<html>maintenance</html>')],
      ['a body without jobs', () => json({ board: 'x' })],
    ])('throws BoardUnavailableError on %s', async (_, answer) => {
      fetch.mockResolvedValue(answer());

      await expect(adapter.fetchJobs('netlify')).rejects.toBeInstanceOf(
        BoardUnavailableError,
      );
    });

    it('says when the body stopped downloading because of the timeout', async () => {
      const res = new Response('{}');
      vi.spyOn(res, 'json').mockRejectedValue(
        new DOMException('timed out', 'TimeoutError'),
      );
      fetch.mockResolvedValue(res);

      await expect(adapter.fetchJobs('netlify')).rejects.toThrow(
        'did not finish in time',
      );
    });

    it('throws BoardUnavailableError when the request times out', async () => {
      fetch.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

      await expect(adapter.fetchJobs('netlify')).rejects.toBeInstanceOf(
        BoardUnavailableError,
      );
    });
  });
});
