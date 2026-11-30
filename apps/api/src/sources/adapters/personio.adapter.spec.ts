import {
  companyName,
  PersonioAdapter,
  titleCompany,
} from './personio.adapter.js';
import { BoardUnavailableError } from './source-adapter.js';

const xml = (body: string, status = 200) => new Response(body, { status });

// Shaped like ottonova.jobs.personio.de/xml
const position = (id: string, extra = '') => `
<position>
    <id>${id}</id>
    <subcompany>Acme Robotics GmbH</subcompany>
    <office>Munich</office>
    ${extra}
    <department>Product and Tech</department>
    <name>Senior Frontend Engineer (m/f/d) &amp; Lead</name>
    <jobDescriptions>
        <jobDescription>
            <name>The Role: How you&#039;ll make an impact</name>
            <value><![CDATA[<p>Build our <b>React</b> app</p>]]></value>
        </jobDescription>
        <jobDescription>
            <name>What you need</name>
            <value><![CDATA[<ul><li>TypeScript</li></ul>]]></value>
        </jobDescription>
    </jobDescriptions>
    <employmentType>permanent</employmentType>
    <createdAt>2026-11-26T13:59:59+00:00</createdAt>
</position>`;

const feed = (...positions: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<workzag-jobs>${positions.join('')}</workzag-jobs>`;

describe('PersonioAdapter', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const adapter = new PersonioAdapter();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The feed and the career page, answered by URL
  const answer = (feedXml: string, title: string) =>
    fetch.mockImplementation(async (url) =>
      (url as string).includes('/xml')
        ? xml(feedXml)
        : xml(`<html><head><title>${title}</title></head></html>`),
    );

  it('names the company from its career page and counts the positions', async () => {
    answer(feed(position('1'), position('2')), 'Jobs bei Acme Robotics GmbH');
    await expect(adapter.getBoard('acme')).resolves.toEqual({
      name: 'Acme Robotics',
      jobCount: 2,
    });
    expect(fetch.mock.calls[0][0]).toBe('https://acme.jobs.personio.de/xml');
  });

  it('falls back to the positions’ legal entity, then to the board ID', async () => {
    answer(feed(position('1')), 'Page Not Found');
    await expect(adapter.getBoard('acme')).resolves.toMatchObject({
      name: 'Acme Robotics',
    });
    answer(feed(), 'Page Not Found');
    await expect(adapter.getBoard('acme')).resolves.toEqual({
      name: 'Acme',
      jobCount: 0,
    });
  });

  it('reads a feed with no positions as an empty board', async () => {
    fetch.mockResolvedValue(xml(feed()));
    await expect(adapter.fetchJobs('acme')).resolves.toEqual([]);
  });

  it('asks nothing for a board ID with a dot, which no subdomain has', async () => {
    await expect(adapter.fetchJobs('n8n.io')).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers null for a company Personio does not know', async () => {
    fetch.mockResolvedValue(
      xml('<!DOCTYPE html><title>Not Found</title>', 404),
    );
    await expect(adapter.getBoard('typo')).resolves.toBeNull();
  });

  it('maps a position, offices and sections in reading order', async () => {
    fetch.mockResolvedValue(
      xml(
        feed(
          position(
            '2908467',
            '<additionalOffices><office>Berlin</office><office>Remote</office></additionalOffices>',
          ),
        ),
      ),
    );
    const [job] = (await adapter.fetchJobs('acme')) ?? [];
    expect(job).toEqual({
      externalId: '2908467',
      // Entities in the feed are decoded once
      title: 'Senior Frontend Engineer (m/f/d) & Lead',
      applyUrl: 'https://acme.jobs.personio.de/job/2908467',
      locationRaw: 'Munich / Berlin / Remote',
      postedAt: new Date('2026-11-26T13:59:59Z'),
      contentHtml:
        '<h3>The Role: How you&apos;ll make an impact</h3><p>Build our <b>React</b> app</p>\n' +
        '<h3>What you need</h3><ul><li>TypeScript</li></ul>',
    });
  });

  it('refuses an HTML page or XML that declares entities', async () => {
    fetch.mockResolvedValue(
      xml(
        '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><workzag-jobs/>',
      ),
    );
    await expect(adapter.fetchJobs('acme')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });

  it('retries a 5xx but not broken XML', async () => {
    fetch.mockResolvedValue(xml('oops', 503));
    await expect(adapter.fetchJobs('acme')).rejects.toMatchObject({
      retryable: true,
    });
    fetch.mockResolvedValue(xml('<workzag-jobs><position>'));
    await expect(adapter.fetchJobs('acme')).rejects.toMatchObject({
      retryable: false,
    });
  });

  it('reads the company out of a career page title', () => {
    expect(titleCompany('Jobs bei ottonova Holding AG')).toBe('ottonova');
    expect(titleCompany('Jobs at tado GmbH')).toBe('tado');
    expect(titleCompany('Jobs bei 1KOMMA5°')).toBe('1KOMMA5°');
    expect(titleCompany('Page Not Found')).toBeNull();
    expect(titleCompany(null)).toBeNull();
  });

  it('names a company by the entity most positions give', () => {
    expect(
      companyName([
        { subcompany: 'Personio SE & Co. KG' },
        { subcompany: 'Personio SE & Co. KG' },
        { subcompany: 'Personio Ltd' },
      ]),
    ).toBe('Personio');
    // An internal code after the entity is dropped too
    expect(
      companyName([
        { subcompany: 'ottonova Holding AG - 9680' },
        { subcompany: 'ottonova Holding AG - 9680' },
      ]),
    ).toBe('ottonova');
    expect(companyName([{}, { subcompany: '  ' }])).toBeNull();
  });
});
