import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs } from './collect-jobs.js';
import { getJson } from './http.js';
import {
  hasWords,
  MAX_SEARCH_JOBS,
  pause,
  remoteFrom,
  tooWide,
} from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Arbeitnow, jobs in Germany and Europe. Its API has no search: it lists
// every job, newest first, 300 a page. A source is our own filter over the
// newest pages ("q=frontend&remote=true"): q's words must all be in the
// title or tags, location in the job's location, remote only remote jobs.
// A job that falls past the pages read drops out like an expired one.
// Its terms (in every answer): free, don't abuse it, link back to the site.
const API = 'https://www.arbeitnow.com/api/job-board-api';
export const ARBEITNOW = 'Arbeitnow';
// 1,500 newest jobs, about the last week or two
const MAX_PAGES = 5;
const PAGE_PAUSE_MS = 1_000;
const TIMEOUT_MS = 20_000;

const answer = z.object({
  data: z.array(z.unknown()),
  links: z.object({ next: z.string().nullish() }).nullish(),
});

const arbeitnowJob = z.object({
  slug: z.string(),
  // The job's page on Arbeitnow, the link back its terms ask for
  url: z.url(),
  title: z.string(),
  company_name: z.string(),
  description: z.string().nullish(),
  remote: z.boolean().nullish(),
  tags: z.array(z.string()).nullish(),
  location: z.string().nullish(),
  // Unix seconds
  created_at: z.number().nullish(),
});
type ArbeitnowJob = z.infer<typeof arbeitnowJob>;

@Injectable()
export class ArbeitnowAdapter implements SourceAdapter {
  readonly provider = 'arbeitnow' as const;
  private readonly logger = new Logger(ArbeitnowAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;

  async getBoard(search: string): Promise<BoardInfo | null> {
    return { name: ARBEITNOW, jobCount: (await this.matching(search)).length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const jobs = await this.matching(search);
    if (jobs.length > MAX_SEARCH_JOBS) throw tooWide(ARBEITNOW, jobs.length);
    return jobs;
  }

  // The newest pages, kept to the jobs the search lets through
  private async matching(search: string): Promise<AdapterJob[]> {
    const filter = new URLSearchParams(search);
    const raw: unknown[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1) await pause(this.pagePauseMs);
      const body = await getJson(`${API}?page=${page}`, answer, TIMEOUT_MS);
      if (!body) throw new BoardUnavailableError('Arbeitnow answered 404');
      raw.push(...body.data);
      if (!body.links?.next) break;
    }
    return collectJobs(
      raw,
      arbeitnowJob,
      (job) => (matches(job, filter) ? toAdapterJob(job) : null),
      `arbeitnow ${search}`,
      this.logger,
    );
  }
}

export function matches(job: ArbeitnowJob, filter: URLSearchParams): boolean {
  if (filter.get('remote') === 'true' && !job.remote) return false;
  const where = filter.get('location');
  if (where && !hasWords(job.location ?? '', where)) return false;
  return hasWords(
    `${job.title} ${(job.tags ?? []).join(' ')}`,
    filter.get('q'),
  );
}

function toAdapterJob(job: ArbeitnowJob): AdapterJob {
  return {
    externalId: job.url,
    title: job.title,
    applyUrl: job.url,
    // "Remote · Berlin": remote, from the place it names
    locationRaw: job.remote ? remoteFrom(job.location) : (job.location ?? null),
    postedAt: job.created_at ? new Date(job.created_at * 1000) : null,
    contentHtml: job.description ?? '',
    companyName: job.company_name.trim(),
  };
}
