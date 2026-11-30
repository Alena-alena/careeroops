import { WorkableAdapter } from './workable.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

// Shaped like apply.workable.com/api/v1/widget/accounts/skroutz?details=true
const job = (overrides: Record<string, unknown> = {}) => ({
  title: 'Business Intelligence Engineer',
  shortcode: '00C85BAC46',
  employment_type: 'Full-time',
  telecommuting: false,
  url: 'https://apply.workable.com/j/00C85BAC46',
  application_url: 'https://apply.workable.com/j/00C85BAC46/apply',
  published_on: '2026-10-21',
  created_at: '2026-10-20',
  country: 'Greece',
  city: 'Athens',
  locations: [
    { country: 'Greece', countryCode: 'GR', city: 'Athens', hidden: false },
  ],
  description: '<p>Data plays a central role</p>',
  ...overrides,
});

describe('WorkableAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new WorkableAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('takes the account name and counts its jobs, without their text', async () => {
    fetch.mockResolvedValue(
      json({ name: 'Skroutz S.A', jobs: [job(), job()] }),
    );
    await expect(adapter.getBoard('skroutz')).resolves.toEqual({
      name: 'Skroutz S.A',
      jobCount: 2,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      'https://apply.workable.com/api/v1/widget/accounts/skroutz',
    );
  });

  it('answers null for an account Workable does not know', async () => {
    fetch.mockResolvedValue(new Response('Not Found', { status: 404 }));
    await expect(adapter.getBoard('typo')).resolves.toBeNull();
  });

  it('maps a job with its text, asking for the details', async () => {
    fetch.mockResolvedValue(json({ name: 'Skroutz', jobs: [job()] }));
    const [mapped] = (await adapter.fetchJobs('skroutz')) ?? [];
    expect(fetch.mock.calls[0][0]).toBe(
      'https://apply.workable.com/api/v1/widget/accounts/skroutz?details=true',
    );
    expect(mapped).toEqual({
      externalId: '00C85BAC46',
      title: 'Business Intelligence Engineer',
      applyUrl: 'https://apply.workable.com/j/00C85BAC46',
      locationRaw: 'Athens, Greece',
      postedAt: new Date('2026-10-21'),
      contentHtml: '<p>Data plays a central role</p>',
    });
  });

  it('adds Remote for a remote job and skips hidden places', async () => {
    fetch.mockResolvedValue(
      json({
        jobs: [
          job({
            telecommuting: true,
            locations: [
              { city: 'Warsaw', country: 'Poland', hidden: false },
              { city: 'Secret', country: 'Nowhere', hidden: true },
            ],
          }),
        ],
      }),
    );
    const [mapped] = (await adapter.fetchJobs('acme')) ?? [];
    expect(mapped.locationRaw).toBe('Warsaw, Poland (Remote)');
  });

  it('fails when no job has the expected shape', async () => {
    fetch.mockResolvedValue(json({ jobs: [{ id: 1 }, { id: 2 }] }));
    await expect(adapter.fetchJobs('acme')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });
});
