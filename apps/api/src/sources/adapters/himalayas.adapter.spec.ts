import { Logger } from '@nestjs/common';
import {
  HIMALAYAS,
  HimalayasAdapter,
  MAX_SEARCH_JOBS,
  remoteIn,
} from './himalayas.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);

// Shaped like a real answer of himalayas.app/jobs/api/search
const job = (slug: string, overrides: Record<string, unknown> = {}) => ({
  title: 'Applied AI Engineer',
  companyName: 'Bjak ',
  companySlug: 'bjak',
  guid: `https://himalayas.app/companies/bjak/jobs/${slug}`,
  applicationLink: `https://himalayas.app/companies/bjak/jobs/${slug}?utm_source=api`,
  description: '<p>Build agents</p>',
  locationRestrictions: ['Poland'],
  pubDate: now - DAY,
  expiryDate: now + 30 * DAY,
  ...overrides,
});
const page = (totalCount: number, jobs: unknown[]) =>
  json({ totalCount, jobs });

describe('HimalayasAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new HimalayasAdapter();
  adapter.pagePauseMs = 0;
  adapter.wait429Ms = 0;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('getBoard names Himalayas and counts what the search matches', async () => {
    fetch.mockResolvedValue(page(318, [job('a')]));

    await expect(adapter.getBoard('q=typescript&country=PL')).resolves.toEqual({
      name: HIMALAYAS,
      jobCount: 318,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      'https://himalayas.app/jobs/api/search?q=typescript&country=PL&sort=recent&page=1',
    );
  });

  it('reads every page, newest first, with each job keeping its employer', async () => {
    fetch
      .mockResolvedValueOnce(
        page(
          41,
          Array.from({ length: 20 }, (_, i) => job(`p1-${i}`)),
        ),
      )
      .mockResolvedValueOnce(
        page(
          41,
          Array.from({ length: 20 }, (_, i) => job(`p2-${i}`)),
        ),
      )
      .mockResolvedValueOnce(
        page(41, [job('p3-0', { companyName: 'Akvelon' })]),
      )
      .mockResolvedValueOnce(page(41, []));

    const jobs = await adapter.fetchJobs('q=ai');

    // Three pages of jobs, then the empty page that ends it
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[2][0]).toContain('&page=3');
    expect(jobs).toHaveLength(41);
    expect(jobs?.[0]).toMatchObject({
      externalId: 'https://himalayas.app/companies/bjak/jobs/p1-0',
      // Their terms: Apply goes through applicationLink
      applyUrl: 'https://himalayas.app/companies/bjak/jobs/p1-0?utm_source=api',
      companyName: 'Bjak',
      locationRaw: 'Remote · Poland',
      postedAt: new Date((now - DAY) * 1000),
    });
    expect(jobs?.at(-1)?.companyName).toBe('Akvelon');
  });

  it('reads past the counted pages when a new job pushed the oldest along', async () => {
    fetch
      .mockResolvedValueOnce(
        page(
          20,
          Array.from({ length: 20 }, (_, i) => job(`a${i}`)),
        ),
      )
      // A job published after page 1 moved the 20th onto page 2
      .mockResolvedValueOnce(page(21, [job('a19'), job('pushed')]))
      .mockResolvedValueOnce(page(21, []));

    const jobs = await adapter.fetchJobs('q=ai');
    expect(jobs?.map((j) => j.externalId)).toContain(
      'https://himalayas.app/companies/bjak/jobs/pushed',
    );
    expect(jobs).toHaveLength(21);
  });

  it('stops at an empty page even if the count promised more', async () => {
    fetch
      .mockResolvedValueOnce(page(60, [job('a')]))
      .mockResolvedValueOnce(page(60, []));

    await expect(adapter.fetchJobs('q=ai')).resolves.toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('passes the expiry on, so the sync closes an expired job at once', async () => {
    fetch
      .mockResolvedValueOnce(
        page(2, [job('open'), job('gone', { expiryDate: now - DAY })]),
      )
      .mockResolvedValueOnce(page(2, []));

    const jobs = await adapter.fetchJobs('q=ai');
    expect(
      jobs?.map((j) => [j.externalId.split('/').at(-1), j.expiresAt]),
    ).toEqual([
      ['open', new Date((now + 30 * DAY) * 1000)],
      ['gone', new Date((now - DAY) * 1000)],
    ]);
  });

  it('refuses a search wider than it reads, instead of closing what it skipped', async () => {
    fetch.mockResolvedValue(page(MAX_SEARCH_JOBS + 1, [job('a')]));

    const err = await adapter.fetchJobs('q=engineer').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BoardUnavailableError);
    expect((err as BoardUnavailableError).retryable).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('waits and asks again when Himalayas says too many requests', async () => {
    fetch
      .mockResolvedValueOnce(
        new Response('slow down', {
          status: 429,
          headers: { 'retry-after': '0' },
        }),
      )
      .mockResolvedValueOnce(page(1, [job('a')]))
      .mockResolvedValueOnce(page(1, []));
    await expect(adapter.fetchJobs('q=ai')).resolves.toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('gives up after three 429s, retryable for the radar', async () => {
    fetch.mockImplementation(async () => new Response('no', { status: 429 }));
    const err = await adapter.fetchJobs('q=ai').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BoardUnavailableError);
    expect((err as BoardUnavailableError).retryable).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('spaces every request to Himalayas, across searches', async () => {
    const paced = new HimalayasAdapter();
    paced.pagePauseMs = 40;
    const at: number[] = [];
    fetch.mockImplementation(async () => {
      at.push(Date.now());
      return page(1, []);
    });
    await Promise.all([paced.getBoard('q=a'), paced.getBoard('q=b')]);
    expect(at).toHaveLength(2);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(35);
  });

  it('fails when the answer is not a search result', async () => {
    fetch.mockResolvedValue(json({ error: 'nope' }));
    await expect(adapter.fetchJobs('q=ai')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });

  it.each([
    [[], 'Remote · Worldwide'],
    [['Poland', 'Croatia'], 'Remote · Poland, Croatia'],
  ])('reads restrictions %j as %s', (countries, text) => {
    expect(remoteIn(countries)).toBe(text);
  });
});
