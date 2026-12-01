import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { getJson } from './http.js';
import { MAX_SEARCH_JOBS, pause, remoteFrom, tooWide } from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Jobicy, remote jobs. A source is a search ("geo=europe&tag=react"), read
// 100 at a time with a cursor. Its feed holds the jobs published in the
// last 7 days, so an older job drops out and closes after three syncs
// without it. Its terms (jobicy.com/jobs-rss-feed): keep the Jobicy
// listing URL when showing a job.
const API = 'https://jobicy.com/api/jobs';
export const JOBICY = 'Jobicy';
const PAGE_SIZE = 100;
const PAGE_PAUSE_MS = 500;
const TIMEOUT_MS = 15_000;

const answer = z.object({
  jobs: z.array(z.unknown()).nullish(),
  hasMore: z.boolean().nullish(),
  nextCursor: z.string().nullish(),
});

const jobicyJob = z.object({
  id: z.union([z.number(), z.string()]),
  // The listing on Jobicy: the link its terms ask to keep
  url: z.url(),
  jobTitle: z.string(),
  companyName: z.string(),
  // "Poland", "Europe", "Anywhere"…
  jobGeo: z.string().nullish(),
  pubDate: z.string().nullish(),
  expiryDate: z.string().nullish(),
  jobDescription: z.string().nullish(),
});

@Injectable()
export class JobicyAdapter implements SourceAdapter {
  readonly provider = 'jobicy' as const;
  private readonly logger = new Logger(JobicyAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;

  async getBoard(search: string): Promise<BoardInfo | null> {
    return { name: JOBICY, jobCount: (await this.read(search)).length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const raw = await this.read(search);
    if (raw.length > MAX_SEARCH_JOBS) throw tooWide(JOBICY, raw.length);
    return collectJobs(
      raw,
      jobicyJob,
      (job) => ({
        externalId: job.url,
        title: job.jobTitle,
        applyUrl: job.url,
        locationRaw: remoteFrom(job.jobGeo),
        postedAt: toDate(job.pubDate),
        contentHtml: job.jobDescription ?? '',
        companyName: job.companyName.trim(),
        expiresAt: toDate(job.expiryDate) ?? undefined,
      }),
      `jobicy ${search}`,
      this.logger,
    );
  }

  // Every page, until there is no more or the search is past the limit
  private async read(search: string): Promise<unknown[]> {
    const raw: unknown[] = [];
    let cursor: string | null = null;
    do {
      if (cursor) await pause(this.pagePauseMs);
      const url: string = `${API}?count=${PAGE_SIZE}&${search}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const body = await getJson(url, answer, TIMEOUT_MS);
      if (!body)
        throw new BoardUnavailableError(`Jobicy answered 404 for ${search}`);
      raw.push(...(body.jobs ?? []));
      cursor = body.hasMore && body.nextCursor ? body.nextCursor : null;
    } while (cursor && raw.length <= MAX_SEARCH_JOBS);
    return raw;
  }
}
