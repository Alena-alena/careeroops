import type { AdapterJob } from '../sources/adapters/source-adapter.js';
import { htmlToText, normalizeJob } from './normalize-job.js';

const job = (overrides: Partial<AdapterJob> = {}): AdapterJob => ({
  externalId: '8861222002',
  title: '  Senior   Frontend Engineer ',
  applyUrl: ' https://job-boards.greenhouse.io/netlify/jobs/8861222002 ',
  locationRaw: ' Remote,  EMEA ',
  postedAt: new Date('2026-10-02T23:35:48Z'),
  contentHtml:
    '&lt;h2&gt;About the team&lt;/h2&gt;&lt;p&gt;We build &amp;amp; ship.&lt;/p&gt;',
  ...overrides,
});

describe('normalizeJob', () => {
  it('cleans the title, location and link and turns the HTML into text', () => {
    expect(normalizeJob(job())).toMatchObject({
      externalId: '8861222002',
      title: 'Senior Frontend Engineer',
      applyUrl: 'https://job-boards.greenhouse.io/netlify/jobs/8861222002',
      locationRaw: 'Remote, EMEA',
      postedAt: new Date('2026-10-02T23:35:48Z'),
      descriptionText: 'About the team\n\nWe build & ship.',
    });
  });

  it('stores an empty location as null', () => {
    expect(normalizeJob(job({ locationRaw: '   ' })).locationRaw).toBeNull();
    expect(normalizeJob(job({ locationRaw: null })).locationRaw).toBeNull();
  });

  describe('contentHash', () => {
    const hash = (overrides: Partial<AdapterJob> = {}) =>
      normalizeJob(job(overrides)).contentHash;

    it('is the same for the same content', () => {
      expect(hash()).toBe(hash());
      expect(hash()).toMatch(/^[0-9a-f]{64}$/);
    });

    it('ignores whitespace and markup that a reader would not see', () => {
      expect(hash({ title: 'Senior Frontend Engineer' })).toBe(hash());
      expect(
        hash({
          contentHtml:
            '&lt;h2&gt;About the team&lt;/h2&gt;\n\n&lt;p&gt;We build &amp;amp; ship.&lt;/p&gt;\n',
        }),
      ).toBe(hash());
    });

    it.each([
      ['title', { title: 'Staff Frontend Engineer' }],
      ['description', { contentHtml: '&lt;p&gt;New text&lt;/p&gt;' }],
      ['location', { locationRaw: 'Warsaw, Poland' }],
      ['apply link', { applyUrl: 'https://example.com/apply' }],
    ])('changes when the %s changes', (_, overrides) => {
      expect(hash(overrides)).not.toBe(hash());
    });

    it('does not change with the posting date', () => {
      expect(hash({ postedAt: new Date('2026-11-20T00:00:00Z') })).toBe(hash());
    });
  });
});

describe('htmlToText', () => {
  it('keeps lists and paragraphs, drops link URLs and images', () => {
    const html =
      '<p>Read <a href="https://x.dev">our blog</a>.</p><img src="a.png"><ul><li>React</li><li>Node</li></ul>';

    expect(htmlToText(html)).toBe('Read our blog.\n\n * React\n * Node');
  });

  it('decodes entities that were escaped twice', () => {
    expect(
      htmlToText('&lt;p&gt;R&amp;amp;D &amp;mdash; 5&amp;nbsp;days&lt;/p&gt;'),
    ).toBe('R&D — 5 days');
  });

  it('turns empty or whitespace-only HTML into an empty string', () => {
    expect(htmlToText('')).toBe('');
    expect(htmlToText('&lt;p&gt; &lt;/p&gt;')).toBe('');
  });
});
