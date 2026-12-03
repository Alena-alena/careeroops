import { Logger } from '@nestjs/common';
import {
  applicationCounts,
  DjinniAdapter,
  postings,
  searchQuery,
} from './djinni.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

// A search page shaped like Djinni's (3 Dec 2026), trimmed to what the
// adapter reads: the JobPosting list, then one block per job with its
// views and applications
type Posting = Record<string, unknown>;

const posting = (id: number, extra: Posting = {}): Posting => ({
  '@context': 'https://schema.org/',
  '@type': 'JobPosting',
  identifier: id,
  url: `https://djinni.co/jobs/${id}-senior-frontend/`,
  title: `Senior Frontend ${id}`,
  description: 'About the team\n\nAngular, RxJS, NgRx',
  datePosted: '2026-11-25T18:55:15.119783',
  validThrough: '2026-12-25T18:55:15.119783',
  hiringOrganization: { '@type': 'Organization', name: ' Dev.Pro ' },
  jobLocationType: 'TELECOMMUTE',
  applicantLocationRequirements: {
    '@type': 'AdministrativeArea',
    address: { '@type': 'PostalAddress', addressRegion: 'Europe' },
  },
  ...extra,
});

const page = (jobs: Posting[], applications: (number | null)[] = []) =>
  `<html><head><script type="application/ld+json">{"@type":"WebSite"}</script>
<script type="application/ld+json">${JSON.stringify(jobs)}</script></head><body>
${jobs
  .map(
    (j, i) => `<li id="job-item-${String(j.identifier)}">
  <span>${100 + i} views</span>
  ${applications[i] === null ? '' : `<span>\n  ${applications[i] ?? 5} applications\n</span>`}
</li>`,
  )
  .join('\n')}
</body></html>`;

describe('DjinniAdapter', () => {
  let adapter: DjinniAdapter;
  let get: ReturnType<typeof vi.fn<(url: string) => Promise<string | null>>>;
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    adapter = new DjinniAdapter();
    adapter.pagePauseMs = 0;
    get = vi.fn();
    adapter.get = get;
  });
  afterEach(() => vi.restoreAllMocks());

  it('reads every page until a short one, with each job’s applicants', async () => {
    const first = Array.from({ length: 15 }, (_, i) => posting(1000 + i));
    get
      .mockResolvedValueOnce(page(first, [84]))
      .mockResolvedValueOnce(page([posting(2000)], [591]));

    const jobs = await adapter.fetchJobs(
      'all_keywords=angular&exp_level=3y,5y',
    );

    expect(get.mock.calls.map(([url]) => url)).toEqual([
      'https://djinni.co/jobs/?all_keywords=angular&exp_level=3y&exp_level=5y',
      'https://djinni.co/jobs/?all_keywords=angular&exp_level=3y&exp_level=5y&page=2',
    ]);
    expect(jobs).toHaveLength(16);
    expect(jobs![0]).toEqual({
      externalId: '1000',
      title: 'Senior Frontend 1000',
      applyUrl: 'https://djinni.co/jobs/1000-senior-frontend/',
      locationRaw: 'Remote · Europe',
      postedAt: expect.any(Date),
      contentHtml: 'About the team\n\nAngular, RxJS, NgRx',
      companyName: 'Dev.Pro',
      expiresAt: expect.any(Date),
      applicants: 84,
    });
    expect(jobs![15].applicants).toBe(591);
  });

  it('keeps a job whose count is missing, without one', async () => {
    get.mockResolvedValueOnce(page([posting(1)], [null]));
    const [job] = (await adapter.fetchJobs('primary_keyword=angular'))!;
    expect(job.applicants).toBeUndefined();
  });

  it('reads an empty search as no jobs', async () => {
    get.mockResolvedValueOnce('<html><body>No jobs found</body></html>');
    expect(await adapter.fetchJobs('all_keywords=cobol')).toEqual([]);
  });

  it('fails, rather than close every job, when jobs show but their data is gone', async () => {
    get.mockResolvedValueOnce('<li id="job-item-1">A job</li>');
    await expect(adapter.fetchJobs('all_keywords=angular')).rejects.toThrow(
      BoardUnavailableError,
    );
  });

  it('fails on a 404', async () => {
    get.mockResolvedValueOnce(null);
    await expect(adapter.fetchJobs('all_keywords=angular')).rejects.toThrow(
      /404/,
    );
  });

  it('names where a job is: remote regions and countries, or the office', async () => {
    get.mockResolvedValueOnce(
      page([
        posting(1, {
          applicantLocationRequirements: [
            { address: { addressCountry: 'UKR' } },
            { address: { addressCountry: 'PL' } },
          ],
        }),
        posting(2, { applicantLocationRequirements: null }),
        posting(3, {
          jobLocationType: null,
          applicantLocationRequirements: null,
          jobLocation: {
            address: {
              addressCountry: 'Ukraine',
              addressLocality: ['Kyiv', 'Lviv'],
            },
          },
        }),
        posting(4, {
          jobLocationType: null,
          applicantLocationRequirements: null,
        }),
      ]),
    );
    const jobs = (await adapter.fetchJobs('all_keywords=angular'))!;
    expect(jobs.map((j) => j.locationRaw)).toEqual([
      'Remote · Ukraine, Poland',
      'Remote',
      'Kyiv, Lviv, Ukraine',
      null,
    ]);
  });

  it('counts the jobs for the check', async () => {
    get.mockResolvedValueOnce(page([posting(1), posting(2)]));
    expect(await adapter.getBoard('all_keywords=angular')).toEqual({
      name: 'Djinni',
      jobCount: 2,
    });
  });
});

describe('Djinni page reading', () => {
  it('turns a kept list back into repeated keys, keywords as they are', () => {
    expect(searchQuery('all_keywords=angular+typescript&region=eu,ukr')).toBe(
      'all_keywords=angular+typescript&region=eu&region=ukr',
    );
  });

  it('skips JSON-LD that is not a job list', () => {
    expect(
      postings(
        '<script type="application/ld+json">{"@type":"WebSite"}</script>',
      ),
    ).toEqual([]);
  });

  it('takes each count from its own job’s block', () => {
    const html = page([posting(1), posting(2), posting(3)], [0, null, 1]);
    expect([...applicationCounts(html)]).toEqual([
      ['1', 0],
      ['3', 1],
    ]);
  });
});
