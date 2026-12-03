import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { getText } from './http.js';
import { MAX_SEARCH_JOBS, pause, tooWide } from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Djinni, the Ukrainian tech job site. A source is a search
// ("all_keywords=angular&exp_level=5y"), read from the site's own search
// pages, 15 jobs a page: no API. Each page carries its jobs as schema.org
// JobPosting data (title, employer, text, place, dates) and, per job, how
// many people viewed it and applied: the one site that says how crowded a
// job is, so the count is kept (`applicants`) and shown. A redesign can
// break the reading; a sync then fails with the reason rather than close
// the jobs. robots.txt allows /jobs/; pages are read one a second, once a
// day. A job's link is its page on Djinni, where it is applied for (a free
// candidate account).
const SITE = 'https://djinni.co/jobs/';
export const DJINNI = 'Djinni';
const PAGE_SIZE = 15;
const PAGE_PAUSE_MS = 1_000;
const TIMEOUT_MS = 20_000;
// Past this, the search is wider than MAX_SEARCH_JOBS anyway
const MAX_PAGES = Math.ceil(MAX_SEARCH_JOBS / PAGE_SIZE) + 1;

// Keys whose values Djinni takes repeated (exp_level=3y&exp_level=5y); the
// source keeps them as one sorted list ("3y,5y"), as board-link.ts spells
// every search
const LIST_KEYS = new Set([
  'exp_level',
  'employment',
  'region',
  'english_level',
]);

const address = z
  .object({
    addressCountry: z.string().nullish(),
    addressRegion: z.string().nullish(),
    addressLocality: z.union([z.string(), z.array(z.string())]).nullish(),
  })
  .nullish();
const places = z
  .union([z.object({ address }), z.array(z.object({ address }))])
  .nullish();

const djinniJob = z.object({
  identifier: z.union([z.number(), z.string()]),
  url: z.url(),
  title: z.string(),
  description: z.string().nullish(),
  datePosted: z.string().nullish(),
  validThrough: z.string().nullish(),
  hiringOrganization: z.object({ name: z.string() }),
  // TELECOMMUTE: remote
  jobLocationType: z.string().nullish(),
  // Where a remote job's people may live
  applicantLocationRequirements: places,
  // The office
  jobLocation: places,
});
type DjinniJob = z.infer<typeof djinniJob>;

@Injectable()
export class DjinniAdapter implements SourceAdapter {
  readonly provider = 'djinni' as const;
  private readonly logger = new Logger(DjinniAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;
  // Tests swap in pages that answer without the network
  get: (url: string) => Promise<string | null> = (url) =>
    getText(url, TIMEOUT_MS);

  async getBoard(search: string): Promise<BoardInfo | null> {
    return { name: DJINNI, jobCount: (await this.read(search)).raw.length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const { raw, applicants } = await this.read(search);
    if (raw.length > MAX_SEARCH_JOBS) throw tooWide(DJINNI, raw.length);
    return collectJobs(
      raw,
      djinniJob,
      (job) => {
        const id = String(job.identifier);
        return {
          externalId: id,
          title: job.title,
          applyUrl: job.url,
          locationRaw: location(job),
          postedAt: toDate(job.datePosted),
          // Plain text with line breaks: normalizeJob reads it as such
          contentHtml: job.description ?? '',
          companyName: job.hiringOrganization.name.trim(),
          expiresAt: toDate(job.validThrough) ?? undefined,
          applicants: applicants.get(id),
        };
      },
      `djinni ${search}`,
      this.logger,
    );
  }

  // Every page until one comes back short, or the search is past the limit
  private async read(
    search: string,
  ): Promise<{ raw: unknown[]; applicants: Map<string, number> }> {
    const raw: unknown[] = [];
    const applicants = new Map<string, number>();
    const query = searchQuery(search);
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1) await pause(this.pagePauseMs);
      const url = `${SITE}?${query}${page > 1 ? `&page=${page}` : ''}`;
      const html = await this.get(url);
      if (html === null) {
        throw new BoardUnavailableError(`Djinni answered 404 for ${search}`);
      }
      const jobs = postings(html);
      for (const [id, count] of applicationCounts(html))
        applicants.set(id, count);
      raw.push(...jobs);
      if (jobs.length < PAGE_SIZE || raw.length > MAX_SEARCH_JOBS) break;
    }
    return { raw, applicants };
  }
}

// The source's search as Djinni's query: a list back to repeated keys
export function searchQuery(search: string): string {
  const params = new URLSearchParams(search);
  const query = new URLSearchParams();
  for (const [key, value] of params) {
    const values = LIST_KEYS.has(key) ? value.split(',') : [value];
    for (const v of values) if (v) query.append(key, v);
  }
  return query.toString();
}

const LD_JSON = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;

// The page's JobPosting list. A page with no job on it has none; one that
// shows jobs but carries no list was redesigned: that fails the sync,
// since an empty list would close every job of the search.
export function postings(html: string): unknown[] {
  for (const [, body] of html.matchAll(LD_JSON)) {
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      continue;
    }
    if (
      Array.isArray(data) &&
      data.some(
        (d) => (d as { '@type'?: unknown } | null)?.['@type'] === 'JobPosting',
      )
    ) {
      return data.filter(
        (d) => (d as { '@type'?: unknown } | null)?.['@type'] === 'JobPosting',
      );
    }
  }
  if (/id="job-item-\d+"/.test(html)) {
    throw new BoardUnavailableError(
      'Djinni’s search page has jobs but no job data the radar can read: the site may have changed',
    );
  }
  return [];
}

// "84 applications" under each job of the page, by the job's id. A job
// whose count can't be found has none: the count is a nicety, never a
// reason to fail.
export function applicationCounts(html: string): Map<string, number> {
  const counts = new Map<string, number>();
  const items = [...html.matchAll(/id="job-item-(\d+)"/g)];
  items.forEach((item, i) => {
    const end = items[i + 1]?.index ?? html.length;
    const block = html.slice(item.index, end);
    const count = /(\d+)\s*applications?\b/.exec(block);
    if (count) counts.set(item[1], Number(count[1]));
  });
  return counts;
}

type Places = DjinniJob['jobLocation'];

const list = (p: Places) => (p ? (Array.isArray(p) ? p : [p]) : []);

// "Remote · Europe", "Remote · Ukraine", "Kyiv, Lviv, Ukraine". A remote job
// with no place named says "Remote" only: Djinni's employers mostly mean
// Ukraine then, so "Worldwide" would promise too much.
export function location(job: DjinniJob): string | null {
  if (job.jobLocationType === 'TELECOMMUTE') {
    const where = [
      ...new Set(
        list(job.applicantLocationRequirements).flatMap(({ address: a }) => {
          const name = a?.addressRegion || country(a?.addressCountry);
          return name ? [name] : [];
        }),
      ),
    ];
    return where.length ? `Remote · ${where.join(', ')}` : 'Remote';
  }
  const offices = list(job.jobLocation).flatMap(({ address: a }) => {
    const cities = [a?.addressLocality ?? []].flat().filter(Boolean);
    const land = country(a?.addressCountry);
    const text = [...cities, ...(land ? [land] : [])].join(', ');
    return text ? [text] : [];
  });
  return offices.length ? [...new Set(offices)].join('; ') : null;
}

// Djinni names a country in full ("Ukraine"), by ISO alpha-2 ("UA") or by
// alpha-3 ("UKR"): one spelling, the English name, for the location rules
const ALPHA3: Record<string, string> = {
  UKR: 'UA',
  POL: 'PL',
  DEU: 'DE',
  ESP: 'ES',
  PRT: 'PT',
  NLD: 'NL',
  GBR: 'GB',
  USA: 'US',
  CAN: 'CA',
  CZE: 'CZ',
  SVK: 'SK',
  ROU: 'RO',
  BGR: 'BG',
  HUN: 'HU',
  LTU: 'LT',
  LVA: 'LV',
  EST: 'EE',
  AUT: 'AT',
  CHE: 'CH',
  FRA: 'FR',
  ITA: 'IT',
  CYP: 'CY',
  MLT: 'MT',
  GEO: 'GE',
  ARM: 'AM',
  MDA: 'MD',
  ISR: 'IL',
  ARE: 'AE',
  SRB: 'RS',
  HRV: 'HR',
  SWE: 'SE',
  DNK: 'DK',
  NOR: 'NO',
  FIN: 'FI',
  IRL: 'IE',
  BEL: 'BE',
};
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

function country(code: string | null | undefined): string | null {
  const text = code?.trim();
  if (!text) return null;
  const alpha2 = /^[A-Z]{3}$/.test(text) ? ALPHA3[text] : text;
  if (alpha2 && /^[A-Z]{2}$/.test(alpha2)) {
    try {
      return regionNames.of(alpha2) ?? text;
    } catch {
      return text;
    }
  }
  return text;
}
