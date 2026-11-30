import { TeamtailorAdapter } from './teamtailor.adapter.js';

const xml = (body: string, status = 200) => new Response(body, { status });

// Shaped like career.teamtailor.com/jobs.rss
const item = (guid: string, extra = '') => `
<item>
  <title>Technology Partnerships Manager</title>
  <description>&lt;p&gt;Grow our &lt;b&gt;integrations&lt;/b&gt; &amp;amp; partners&lt;/p&gt;</description>
  <pubDate>Wed, 25 Nov 2026 16:33:05 +0100</pubDate>
  <link>https://acme.teamtailor.com/jobs/8796302-technology-partnerships-manager</link>
  <guid>${guid}</guid>
  ${extra}
</item>`;

const location = (city: string, country: string) =>
  `<tt:location><tt:name>${city}</tt:name><tt:city>${city}</tt:city><tt:country>${country}</tt:country></tt:location>`;

const feed = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:tt="https://teamtailor.com/locations">
  <channel>
    <title>Acme</title>
    <link>https://acme.teamtailor.com/jobs</link>
    ${items.join('')}
  </channel>
</rss>`;

describe('TeamtailorAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new TeamtailorAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('takes the company from the channel title and counts the jobs', async () => {
    fetch.mockResolvedValue(xml(feed(item('a'), item('b'))));
    await expect(adapter.getBoard('acme')).resolves.toEqual({
      name: 'Acme',
      jobCount: 2,
    });
    expect(fetch.mock.calls[0][0]).toBe('https://acme.teamtailor.com/jobs.rss');
  });

  it('reads a site with no jobs as an empty board', async () => {
    fetch.mockResolvedValue(xml(feed()));
    await expect(adapter.fetchJobs('acme')).resolves.toEqual([]);
  });

  it('asks nothing for a board ID with a dot, which no subdomain has', async () => {
    await expect(adapter.getBoard('n8n.io')).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers null for a site Teamtailor does not know', async () => {
    fetch.mockResolvedValue(xml('<!DOCTYPE html><title>404</title>', 404));
    await expect(adapter.getBoard('typo')).resolves.toBeNull();
  });

  it('maps an item: places with the work mode, its HTML decoded once', async () => {
    fetch.mockResolvedValue(
      xml(
        feed(
          item(
            'ec7d54b0',
            `<remoteStatus>hybrid</remoteStatus><tt:locations>${location('Stockholm', 'Sweden')}${location('Warsaw', 'Poland')}</tt:locations>`,
          ),
        ),
      ),
    );
    const [job] = (await adapter.fetchJobs('acme')) ?? [];
    expect(job).toEqual({
      externalId: 'ec7d54b0',
      title: 'Technology Partnerships Manager',
      applyUrl:
        'https://acme.teamtailor.com/jobs/8796302-technology-partnerships-manager',
      locationRaw: 'Stockholm, Sweden / Warsaw, Poland (Hybrid)',
      postedAt: new Date('2026-11-25T15:33:05Z'),
      contentHtml: '<p>Grow our <b>integrations</b> &amp; partners</p>',
    });
  });

  it('reads a fully remote job with no place as Remote', async () => {
    fetch.mockResolvedValue(
      xml(feed(item('x', '<remoteStatus>fully</remoteStatus><tt:locations/>'))),
    );
    const [job] = (await adapter.fetchJobs('acme')) ?? [];
    expect(job.locationRaw).toBe('Remote');
  });
});
