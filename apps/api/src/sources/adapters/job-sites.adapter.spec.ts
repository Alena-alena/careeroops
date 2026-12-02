import { Logger } from '@nestjs/common';
import { ArbeitnowAdapter } from './arbeitnow.adapter.js';
import { JobicyAdapter } from './jobicy.adapter.js';
import { RemoteOkAdapter } from './remoteok.adapter.js';
import { RemotiveAdapter } from './remotive.adapter.js';
import { MAX_SEARCH_JOBS } from './search-feed.js';
import { BoardUnavailableError } from './source-adapter.js';
import { WeWorkRemotelyAdapter } from './weworkremotely.adapter.js';
import { WorkableSearchAdapter } from './workable-search.adapter.js';
import { LeverEuAdapter } from './lever.adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const text = (body: string) => new Response(body, { status: 200 });

// Answers shaped like each site's real one (1 Dec 2026), trimmed to the
// fields the adapters read
describe('Job-site adapters', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Workable search: every page by its token, the employer, remote kept', async () => {
    const job = (id: string, over: object = {}) => ({
      id,
      title: `Frontend ${id}`,
      url: `https://jobs.workable.com/view/${id}`,
      description: '<p>React</p>',
      requirementsSection: '<p>TypeScript</p>',
      locations: ['TELECOMMUTE', 'Warsaw, Masovian Voivodeship, Poland'],
      workplace: 'remote',
      created: '2026-11-26T17:19:07.083Z',
      company: { title: ' SupportYourApp ' },
      ...over,
    });
    fetch
      .mockResolvedValueOnce(
        json({ totalSize: 2, nextPageToken: 'next 1', jobs: [job('a')] }),
      )
      .mockResolvedValueOnce(
        json({
          totalSize: 2,
          jobs: [
            job('b', { locations: ['Kraków, Poland'], workplace: 'hybrid' }),
          ],
        }),
      );
    const adapter = new WorkableSearchAdapter();
    adapter.pagePauseMs = 0;
    const jobs = await adapter.fetchJobs('query=react&location=poland');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      'https://jobs.workable.com/api/v1/jobs?query=react&location=poland',
      'https://jobs.workable.com/api/v1/jobs?query=react&location=poland&pageToken=next%201',
    ]);
    expect(jobs).toEqual([
      expect.objectContaining({
        externalId: 'a',
        applyUrl: 'https://jobs.workable.com/view/a',
        companyName: 'SupportYourApp',
        locationRaw: 'Warsaw, Masovian Voivodeship, Poland (Remote)',
        contentHtml: '<p>React</p>\n<p>TypeScript</p>\n',
      }),
      expect.objectContaining({
        externalId: 'b',
        locationRaw: 'Kraków, Poland (Hybrid)',
      }),
    ]);
  });

  it('Workable search: refuses a search wider than the radar reads', async () => {
    fetch.mockResolvedValue(json({ totalSize: MAX_SEARCH_JOBS + 1, jobs: [] }));
    await expect(
      new WorkableSearchAdapter().fetchJobs('query=engineer'),
    ).rejects.toBeInstanceOf(BoardUnavailableError);
  });

  it('Lever EU: the same API on its EU host', async () => {
    fetch.mockResolvedValue(json([]));
    await new LeverEuAdapter().fetchJobs('xtb');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://api.eu.lever.co/v0/postings/xtb?mode=json',
    );
  });

  it('Remotive: one request, the job page as its link, where from as remote', async () => {
    fetch.mockResolvedValue(
      json({
        jobs: [
          {
            id: 1,
            url: 'https://remotive.com/remote-jobs/software-development/react-1',
            title: 'React Developer',
            company_name: ' Acme ',
            publication_date: '2026-11-29T10:00:00',
            candidate_required_location: 'Europe',
            description: '<p>React</p>',
          },
        ],
      }),
    );
    const jobs = await new RemotiveAdapter().fetchJobs('search=react');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://remotive.com/api/remote-jobs?search=react',
    );
    expect(jobs).toEqual([
      expect.objectContaining({
        externalId:
          'https://remotive.com/remote-jobs/software-development/react-1',
        applyUrl:
          'https://remotive.com/remote-jobs/software-development/react-1',
        companyName: 'Acme',
        locationRaw: 'Remote · Europe',
      }),
    ]);
  });

  it('Remotive filters its answer itself: its API ignores the search', async () => {
    const job = (id: number, title: string, category: string) => ({
      id,
      url: `https://remotive.com/remote-jobs/x-${id}`,
      title,
      company_name: 'Acme',
      category,
      tags: [],
    });
    fetch.mockResolvedValue(
      json({
        jobs: [
          job(1, 'Senior React Engineer', 'Software Development'),
          job(2, 'Freelance Copywriter', 'Writing'),
          job(3, 'React Native Support', 'Customer Service'),
        ],
      }),
    );
    const jobs = await new RemotiveAdapter().fetchJobs(
      'search=react&category=software-dev',
    );
    expect(jobs!.map((j) => j.title)).toEqual(['Senior React Engineer']);
  });

  it('Remotive refuses a search wider than the radar reads', async () => {
    const one = (i: number) => ({
      id: i,
      url: `https://remotive.com/x-${i}`,
      title: 't',
      company_name: 'c',
      category: 'Software Development',
    });
    fetch.mockResolvedValue(
      json({
        jobs: Array.from({ length: MAX_SEARCH_JOBS + 1 }, (_, i) => one(i)),
      }),
    );
    await expect(
      new RemotiveAdapter().fetchJobs('category=software-dev'),
    ).rejects.toBeInstanceOf(BoardUnavailableError);
  });

  it('Jobicy follows the cursor to the last page and keeps the expiry', async () => {
    const job = (id: number) => ({
      id,
      url: `https://jobicy.com/jobs/${id}-engineer`,
      jobTitle: 'Engineer',
      companyName: 'Dropbox',
      jobGeo: 'Poland',
      pubDate: '2026-12-01T09:54:38+00:00',
      expiryDate: '2026-12-31T23:59:59+00:00',
    });
    fetch
      .mockResolvedValueOnce(
        json({ jobs: [job(1)], hasMore: true, nextCursor: 'c/2' }),
      )
      .mockResolvedValueOnce(
        json({ jobs: [job(2)], hasMore: false, nextCursor: null }),
      );
    const adapter = new JobicyAdapter();
    adapter.pagePauseMs = 0;
    const jobs = await adapter.fetchJobs('tag=react');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      'https://jobicy.com/api/jobs?count=100&tag=react',
      'https://jobicy.com/api/jobs?count=100&tag=react&cursor=c%2F2',
    ]);
    expect(jobs).toHaveLength(2);
    expect(jobs![0]).toMatchObject({
      locationRaw: 'Remote · Poland',
      expiresAt: new Date('2026-12-31T23:59:59Z'),
    });
  });

  it('Remote OK skips the terms that come first', async () => {
    // A fresh answer each call: getBoard and fetchJobs both read it
    fetch.mockImplementation(async () =>
      json([
        { legal: 'API Terms of Service: please link back' },
        {
          id: '1',
          url: 'https://remoteOK.com/remote-jobs/1',
          position: 'Senior React Engineer',
          company: 'Loopio',
          location: '',
          date: '2026-11-27T10:00:00+00:00',
        },
      ]),
    );
    const adapter = new RemoteOkAdapter();
    await expect(adapter.getBoard('tag=react')).resolves.toEqual({
      name: 'Remote OK',
      jobCount: 1,
    });
    expect((await adapter.fetchJobs('tag=react'))![0]).toMatchObject({
      title: 'Senior React Engineer',
      locationRaw: 'Remote · Worldwide',
    });
  });

  it('Arbeitnow keeps the jobs its own filter lets through, over the newest pages', async () => {
    const job = (
      slug: string,
      title: string,
      remote: boolean,
      location = 'Berlin',
    ) => ({
      slug,
      url: `https://www.arbeitnow.com/jobs/companies/acme/${slug}`,
      title,
      company_name: 'Acme',
      remote,
      tags: ['Software Development'],
      location,
      created_at: 1796122851,
    });
    fetch
      .mockResolvedValueOnce(
        json({
          data: [
            job('a', 'Senior Frontend Engineer', true),
            job('b', 'Backend Engineer', true),
          ],
          links: { next: 'https://www.arbeitnow.com/api/job-board-api?page=2' },
        }),
      )
      .mockResolvedValueOnce(
        json({
          data: [job('c', 'Frontend Developer', false)],
          links: { next: null },
        }),
      );
    const adapter = new ArbeitnowAdapter();
    adapter.pagePauseMs = 0;
    const jobs = await adapter.fetchJobs('q=frontend&remote=true');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(jobs!.map((j) => j.title)).toEqual(['Senior Frontend Engineer']);
    expect(jobs![0].locationRaw).toBe('Remote · Berlin');
  });

  it('We Work Remotely reads a category feed, the company from the title', async () => {
    fetch.mockResolvedValue(
      text(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Front-End</title>
<item>
  <title>Bybit: Senior React Developer</title>
  <region>Anywhere in the World</region>
  <skills>React, TypeScript</skills>
  <description>&lt;p&gt;Build the web app&lt;/p&gt;</description>
  <pubDate>Tue, 01 Dec 2026 06:03:05 +0000</pubDate>
  <expires_at>Thu, 31 Dec 2026 06:03:05 +0000</expires_at>
  <link>https://weworkremotely.com/remote-jobs/bybit-senior-react-developer</link>
</item>
<item>
  <title>Bybit: VIP Relationship Manager</title>
  <region>Europe Only</region>
  <link>https://weworkremotely.com/remote-jobs/bybit-vip</link>
</item>
</channel></rss>`),
    );
    const jobs = await new WeWorkRemotelyAdapter().fetchJobs(
      'category=remote-front-end-programming-jobs&q=react',
    );
    expect(fetch.mock.calls[0][0]).toBe(
      'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss',
    );
    expect(jobs).toEqual([
      expect.objectContaining({
        companyName: 'Bybit',
        title: 'Senior React Developer',
        locationRaw: 'Remote · Worldwide',
        contentHtml: '<p>Build the web app</p>',
      }),
    ]);
  });

  it('We Work Remotely: no such category is no board', async () => {
    fetch.mockResolvedValue(new Response('', { status: 404 }));
    await expect(
      new WeWorkRemotelyAdapter().getBoard('category=nope'),
    ).resolves.toBeNull();
  });
});
