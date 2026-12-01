import type { AdapterJob } from '../sources/adapters/source-adapter.js';
import { htmlToText, normalizeJob } from './normalize-job.js';

const job = (overrides: Partial<AdapterJob> = {}): AdapterJob => ({
  externalId: '8861222002',
  title: '  Senior   Frontend Engineer ',
  applyUrl: ' https://job-boards.greenhouse.io/netlify/jobs/8861222002 ',
  locationRaw: ' Remote,  EMEA ',
  postedAt: new Date('2026-10-02T23:35:48Z'),
  contentHtml: '<h2>About the team</h2><p>We build &amp; ship.</p>',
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
            '<h2>About the team</h2>\n\n<p>We build &amp; ship.</p>\n',
        }),
      ).toBe(hash());
    });

    it.each([
      ['title', { title: 'Staff Frontend Engineer' }],
      ['description', { contentHtml: '<p>New text</p>' }],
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

  it('decodes entities', () => {
    expect(htmlToText('<p>R&amp;D &mdash; 5&nbsp;days</p>')).toBe(
      'R&D — 5 days',
    );
  });

  it('keeps table columns apart', () => {
    const html =
      '<table><tr><th>Level</th><th>Range</th></tr><tr><td>Senior</td><td>$180k</td></tr></table>';

    expect(htmlToText(html)).toBe('Level    Range\nSenior   $180k');
  });

  it('leaves escaped markup as visible text', () => {
    expect(htmlToText('<p>Use &lt;b&gt; for bold</p>')).toBe(
      'Use <b> for bold',
    );
  });

  it('turns empty or whitespace-only HTML into an empty string', () => {
    expect(htmlToText('')).toBe('');
    expect(htmlToText('<p> </p>')).toBe('');
  });

  it('keeps the lines of a posting written as Markdown, not HTML', () => {
    const md =
      '<div class="description">\n## Company Overview\nDisroot builds &amp; ships.\n\n## Key Responsibilities\n* Build the **web** app\n* Review code\n</div>';
    expect(htmlToText(md)).toBe(
      'Company Overview\nDisroot builds & ships.\n\nKey Responsibilities\n• Build the web app\n• Review code',
    );
  });

  it('still reads real HTML as HTML: its source line breaks are spaces', () => {
    expect(htmlToText('<p>One\nsentence.</p><p>Next</p>')).toBe(
      'One sentence.\n\nNext',
    );
  });
});
