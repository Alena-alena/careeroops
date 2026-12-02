import { Logger } from '@nestjs/common';
import {
  CareersPageAdapter,
  jobLinks,
  placeFromPath,
  placeFromTitle,
  toJob,
} from './careers-page.adapter.js';

// Shaped like AllStarsIT's Webflow pages (2 Dec 2026), trimmed
const LISTING = `<html><head><title>Explore ALLSTARSIT Job Opportunities</title></head><body>
<nav><a href="/careers">Careers</a><a href="/careers/referral-program">Referral</a></nav>
<a href="/job-posts/mobile-developer-poland-remote-jopht3">Mobile Developer</a>
<a href="/job-posts/mobile-developer-poland-remote-jopht3#apply">Apply</a>
<a href="https://www.allstarsit.com/job-posts/senior-full-stack-engineer-ts-react-portugal-zcxbe3/">Full stack</a>
<a href="https://elsewhere.com/job-posts/not-theirs">Elsewhere</a>
<a href="#open-positions">Open positions</a>
</body></html>`;

const JOB = `<html><head><title>Mobile Developer - React native - Europe in NDA - ALLSTARSIT Careers</title></head>
<body><nav><a href="/what-we-do">What we do</a></nav>
<h1 class="heading">Mobile Developer - React native - Europe</h1>
<div class="job-body w-richtext"><p>We need <strong>React Native</strong> &amp; TypeScript.</p><script>x()</script></div>
<section class="cta">Apply now</section><footer>© ALLSTARSIT</footer></body></html>`;

describe('Careers page adapter', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('finds the links to its own job pages, each once', () => {
    expect(
      jobLinks(LISTING, 'https://www.allstarsit.com/careers/jobs'),
    ).toEqual([
      'https://www.allstarsit.com/job-posts/mobile-developer-poland-remote-jopht3',
      'https://www.allstarsit.com/job-posts/senior-full-stack-engineer-ts-react-portugal-zcxbe3',
    ]);
  });

  it('knows the folders other sites keep their jobs in', () => {
    const page = [
      '/job-offer/ai-product-manager',
      '/career/fullstack-typescript-developer-react-node-js-8pkDO/',
      '/career/46-ux-ui-designer-with-full-stack-skills',
      '/careers/referral-program',
      '/case-studies/bnp-paribas',
    ]
      .map((p) => `<a href="${p}">x</a>`)
      .join('');
    expect(jobLinks(page, 'https://vazco.eu/careers')).toEqual([
      'https://vazco.eu/job-offer/ai-product-manager',
      'https://vazco.eu/career/fullstack-typescript-developer-react-node-js-8pkDO',
      'https://vazco.eu/career/46-ux-ui-designer-with-full-stack-skills',
    ]);
  });

  it('reads a job: its title, its own text, where from by its address', () => {
    const url =
      'https://www.allstarsit.com/job-posts/mobile-developer-poland-remote-jopht3';
    const job = toJob(url, JOB)!;
    expect(job).toMatchObject({
      externalId: '/job-posts/mobile-developer-poland-remote-jopht3',
      title: 'Mobile Developer - React native - Europe',
      applyUrl: url,
      // The title's place wins over the address's
      locationRaw: 'Europe',
      postedAt: null,
    });
    expect(job.contentHtml).toContain('React Native');
    expect(job.contentHtml).not.toContain('What we do');
    expect(job.contentHtml).not.toContain('x()');
  });

  it('takes where from out of the title, the place and the format', () => {
    expect(
      placeFromTitle('DevSecOps Engineer - Security - Poland (Remote)'),
    ).toBe('Poland (Remote)');
    expect(
      placeFromTitle('Technical Support Engineer - Tier 2 - Poland - Remote'),
    ).toBe('Poland · Remote');
    expect(placeFromTitle('Backend Developer')).toBeNull();
  });

  it('keeps a slug whose last word is a word, not a random tail', () => {
    expect(placeFromPath('https://a.com/jobs/frontend-engineer-poland')).toBe(
      'Frontend engineer poland',
    );
  });

  it('reads the page, then each job page; names the site by its domain', async () => {
    const adapter = new CareersPageAdapter();
    adapter.pagePauseMs = 0;
    const read = vi.fn(async (url: string) =>
      url.endsWith('/careers/jobs') ? LISTING : JOB,
    );
    adapter.read = read;
    await expect(
      adapter.getBoard('www.allstarsit.com/careers/jobs'),
    ).resolves.toEqual({ name: 'Allstarsit', jobCount: 2 });
    const jobs = await adapter.fetchJobs('www.allstarsit.com/careers/jobs');
    expect(jobs).toHaveLength(2);
    expect(read).toHaveBeenCalledWith(
      'https://www.allstarsit.com/job-posts/senior-full-stack-engineer-ts-react-portugal-zcxbe3',
    );
  });

  it('is no careers page when it links to no job', async () => {
    const adapter = new CareersPageAdapter();
    adapter.read = async () => '<html><a href="/about">About</a></html>';
    await expect(adapter.getBoard('example.com/careers')).resolves.toBeNull();
  });
});
