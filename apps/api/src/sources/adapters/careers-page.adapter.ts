import { Injectable, Logger } from '@nestjs/common';
import { decodeHTML } from 'entities';
import { readPublicPage } from '../board-finder.js';
import { placesIn } from '../../matching/places.js';
import { pause } from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// A company's own careers page, for one that posts its jobs on its own site
// and on no board system (AllStarsIT: a Webflow page, /careers/jobs, with a
// page per job at /job-posts/…). A source is the page's address without its
// scheme ("www.allstarsit.com/careers/jobs"). The radar reads the page,
// follows each link to a job on the same site, and reads that job's title
// and text. Reading HTML: a redesign of the site can break it, and a sync
// then fails with the reason. Only public pages are fetched
// (readPublicPage), one a second.
const MAX_JOBS = 150;
const PAGE_PAUSE_MS = 1_000;

// A path that is one job, by its folder: /job-posts/x, /jobs/x,
// /job-offer/x (Vazco), /career/x (Boldare, Polcode), /vacancies/x,
// /positions/x, /openings/x, /oferty-pracy/x. Not /careers/x: that is as
// often "referral program" as a job; the singular /career/ is the job list
const JOB_PATH =
  /^\/(?:[a-z]{2}\/)?(?:job-posts?|jobs?|job-offers?|career|vacanc(?:y|ies)|positions?|openings?|roles?|oferty(?:-pracy)?|oferta|praca)\/[a-z0-9][a-z0-9-_.]*\/?$/i;

@Injectable()
export class CareersPageAdapter implements SourceAdapter {
  readonly provider = 'careers_page' as const;
  private readonly logger = new Logger(CareersPageAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;
  // Tests swap in a page reader that answers without the network
  read: (url: string) => Promise<string> = readPublicPage;

  // The page, its name and how many jobs it links to; null when it links
  // to none (no careers page there, or one built by JavaScript)
  async getBoard(boardId: string): Promise<BoardInfo | null> {
    const html = await this.read(`https://${boardId}`);
    const links = jobLinks(html, `https://${boardId}`);
    if (!links.length) return null;
    return { name: siteName(html, boardId), jobCount: links.length };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    const listing = `https://${boardId}`;
    const html = await this.read(listing);
    if (!html) {
      throw new BoardUnavailableError(`${boardId} did not answer`);
    }
    const links = jobLinks(html, listing).slice(0, MAX_JOBS);
    // A page that lists no job now: its jobs are gone, or the site changed
    // and the reader no longer finds them. Both close them; the log says
    if (!links.length) {
      this.logger.warn(`${boardId}: no job links found on the page`);
      return [];
    }
    const jobs: AdapterJob[] = [];
    for (const [i, link] of links.entries()) {
      if (i > 0) await pause(this.pagePauseMs);
      const page = await this.read(link);
      const job = page ? toJob(link, page) : null;
      if (job) jobs.push(job);
      else this.logger.warn(`${boardId}: could not read ${link}`);
    }
    return jobs;
  }
}

// The links on a page to its own job pages, each once, in page order
export function jobLinks(html: string, pageUrl: string): string[] {
  const base = new URL(pageUrl);
  const found = new Set<string>();
  for (const [, href] of html.matchAll(/href="([^"#]+)"/gi)) {
    let url: URL;
    try {
      url = new URL(decodeHTML(href), base);
    } catch {
      continue;
    }
    if (url.hostname !== base.hostname || !JOB_PATH.test(url.pathname)) {
      continue;
    }
    found.add(`${url.origin}${url.pathname.replace(/\/$/, '')}`);
  }
  return [...found];
}

// One job page as a job: its title from <h1> (else the page title), its
// text from the article's rich text (Webflow's w-richtext, else <main>,
// else <body>), and where from as its address says ("…-poland-remote-x1")
export function toJob(url: string, html: string): AdapterJob | null {
  const title =
    textOf(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '') ||
    textOf(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').split(
      ' - ',
    )[0];
  if (!title) return null;
  const body =
    richText(html) ??
    html.match(/<main[\s\S]*?<\/main>/i)?.[0] ??
    html.match(/<body[\s\S]*?<\/body>/i)?.[0] ??
    '';
  return {
    externalId: new URL(url).pathname,
    title,
    applyUrl: url,
    locationRaw: placeFromTitle(title) ?? placeFromPath(url),
    postedAt: null,
    contentHtml: body
      .replace(/<(script|style|nav|header|footer)[\s\S]*?<\/\1>/gi, '')
      .trim(),
  };
}

// The first rich-text block (Webflow's CMS body): the job's own text, not
// the site's menus around it
function richText(html: string): string | null {
  const start = html.search(/<div[^>]*class="[^"]*w-richtext[^"]*"/i);
  if (start < 0) return null;
  // Up to the next big section: the block's own closing tag can't be found
  // without parsing, and its text is what matters
  const rest = html.slice(start);
  const end = rest.search(/<(?:section|footer)\b/i);
  return end > 0 ? rest.slice(0, end) : rest.slice(0, 50_000);
}

// Where from, as the title says it: its parts after the role that name a
// place or a work format ("DevSecOps Engineer - Security - Poland (Remote)"
// → "Poland (Remote)"; "… - Tier 2 - Poland - Remote" → "Poland · Remote").
// Null when no part does
export function placeFromTitle(title: string): string | null {
  const parts = title
    .split(/\s[-–—|]\s/)
    .slice(1)
    .filter(
      (part) =>
        placesIn(part).length > 0 || /\b(remote|hybrid|on-?site)\b/i.test(part),
    );
  return parts.length ? parts.join(' · ') : null;
}

// "mobile-developer-poland-remote-jopht3" → "Mobile developer poland
// remote": the slug without its random tail, which names the place and the
// format as the site writes them. The fit's location rule reads it; the
// AI's reading, when asked for, reads the text
export function placeFromPath(url: string): string | null {
  const slug = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '';
  const words = slug.split('-');
  // The random tail: a short token with digits ("jopht3", "4hzgqd")
  if (
    words.length > 1 &&
    /\d/.test(words.at(-1)!) &&
    words.at(-1)!.length <= 8
  ) {
    words.pop();
  }
  const text = words.join(' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

function textOf(html: string): string {
  return decodeHTML(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// The site's own name for itself (og:site_name), else its domain's name:
// "www.allstarsit.com" is Allstarsit. Not the page title, which is a
// sentence ("Explore ALLSTARSIT Job Opportunities")
function siteName(html: string, boardId: string): string {
  const site = html.match(
    /<meta[^>]+property="og:site_name"[^>]+content="([^"]+)"/i,
  )?.[1];
  if (site) return textOf(site);
  const name = boardId
    .split('/')[0]
    .replace(/^www\./, '')
    .split('.')[0];
  return name[0].toUpperCase() + name.slice(1);
}
