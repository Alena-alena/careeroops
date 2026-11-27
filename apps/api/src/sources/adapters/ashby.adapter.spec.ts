import { AshbyAdapter } from './ashby.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const html = (body: string) => new Response(body, { status: 200 });

// Shaped like a real answer of api.ashbyhq.com/posting-api/job-board/linear
const job = (overrides: Record<string, unknown> = {}) => ({
  id: 'd3bc1ced-3ce4-4086-a050-555055dbb1ff',
  title: 'Senior / Staff Fullstack Engineer',
  jobUrl:
    'https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff',
  location: 'Europe',
  secondaryLocations: [{ location: 'North America' }],
  publishedAt: '2021-04-27T20:13:45.158+00:00',
  isListed: true,
  descriptionHtml: '<p>At Linear, we build</p>',
  workplaceType: 'Remote',
  isRemote: true,
  ...overrides,
});

describe('AshbyAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new AshbyAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('takes the company name from the page title, without "Jobs"', async () => {
    fetch.mockImplementation(async (url) =>
      (url as string).startsWith('https://api.ashbyhq.com')
        ? json({ jobs: [job()] })
        : html('<title>OpenAI Jobs</title>'),
    );

    await expect(adapter.getBoard('openai')).resolves.toEqual({
      name: 'OpenAI',
      jobCount: 1,
    });
  });

  it('maps a job with all its locations', async () => {
    fetch.mockResolvedValue(json({ jobs: [job()] }));

    await expect(adapter.fetchJobs('linear')).resolves.toEqual([
      {
        externalId: 'd3bc1ced-3ce4-4086-a050-555055dbb1ff',
        title: 'Senior / Staff Fullstack Engineer',
        applyUrl:
          'https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff',
        locationRaw: 'Europe / North America (Remote)',
        postedAt: new Date('2021-04-27T20:13:45.158+00:00'),
        contentHtml: '<p>At Linear, we build</p>',
      },
    ]);
  });

  it('leaves out unlisted jobs, which are not on the board', async () => {
    fetch.mockResolvedValue(
      json({ jobs: [job(), job({ id: 'hidden', isListed: false })] }),
    );
    const jobs = await adapter.fetchJobs('linear');
    expect(jobs?.map((j) => j.externalId)).toEqual([
      'd3bc1ced-3ce4-4086-a050-555055dbb1ff',
    ]);
  });

  it('fails when no job can be read', async () => {
    fetch.mockResolvedValue(json({ jobs: [{ id: 1 }] }));
    await expect(adapter.fetchJobs('linear')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });

  it('answers null for a board Ashby does not know', async () => {
    fetch.mockResolvedValue(json({}, 404));
    await expect(adapter.getBoard('typo')).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
});
