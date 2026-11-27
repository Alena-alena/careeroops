import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs } from './collect-jobs.js';
import { getJson } from './http.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Himalayas, a remote-jobs aggregator (docs/decisions/004-himalayas.md).
// A source here is a saved search, not one company's board: its boardId is
// the search's query string, such as "country=PL&q=typescript". No key
// needed. Its terms: name Himalayas as the source with a link to the job,
// apply through its applicationLink, drop expired jobs, and don't pass the
// jobs on to other job boards.
const API = 'https://himalayas.app/jobs/api/search';
// The company every Himalayas source belongs to: the feed's publisher. Each
// job gets its own employer from the answer.
export const HIMALAYAS = 'Himalayas';
// The search answers 20 jobs a page
const PAGE_SIZE = 20;
// A search wider than this is refused rather than read in part: a job past
// the last page read would look gone and be closed. 15 pages, read ~1 s apart.
export const MAX_SEARCH_JOBS = 300;
const PAGE_PAUSE_MS = 1_000;
const TIMEOUT_MS = 15_000;

const searchAnswer = z.object({
  totalCount: z.number(),
  jobs: z.array(z.unknown()),
});

// Only the fields we use
const himalayasJob = z.object({
  // The job's page on Himalayas: stable, unique, the link the terms ask for
  guid: z.url(),
  title: z.string(),
  companyName: z.string(),
  applicationLink: z.url(),
  description: z.string().nullish(),
  locationRestrictions: z.array(z.string()).nullish(),
  // Unix seconds. pubDate is "when the job was last updated", the closest
  // to a posting date they give: an edited job reads as posted again
  pubDate: z.number().nullish(),
  expiryDate: z.number().nullish(),
});

@Injectable()
export class HimalayasAdapter implements SourceAdapter {
  readonly provider = 'himalayas' as const;
  private readonly logger = new Logger(HimalayasAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;

  // A search always "exists"; jobCount tells how wide it is
  async getBoard(search: string): Promise<BoardInfo | null> {
    const first = await this.page(search, 1);
    return { name: HIMALAYAS, jobCount: first.totalCount };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const first = await this.page(search, 1);
    if (first.totalCount > MAX_SEARCH_JOBS) {
      // Not retryable: the next try gets the same answer
      throw new BoardUnavailableError(
        `The search matches ${first.totalCount} jobs; the radar reads up to ${MAX_SEARCH_JOBS}. Narrow it and add it again.`,
      );
    }
    const raw = [...first.jobs];
    // Read until an empty page, not just the pages the count promised: a job
    // published meanwhile pushes the oldest onto the next page, and missing
    // it would close it. Short pages happen, so only an empty one ends it;
    // a couple of pages past the count bound it.
    const lastPage = Math.ceil(first.totalCount / PAGE_SIZE) + 2;
    for (let n = 2; n <= lastPage && first.jobs.length > 0; n++) {
      await pause(this.pagePauseMs);
      const next = await this.page(search, n);
      if (next.jobs.length === 0) break;
      raw.push(...next.jobs);
    }
    const now = Date.now() / 1000;
    return collectJobs(
      raw,
      himalayasJob,
      (job) => toAdapterJob(job, now),
      `himalayas ${search}`,
      this.logger,
    );
  }

  private async page(search: string, n: number) {
    // Newest first, so the pages stay in the same order between requests
    const answer = await getJson(
      `${API}?${search}&sort=recent&page=${n}`,
      searchAnswer,
      TIMEOUT_MS,
    );
    // The search endpoint never answers 404 for a real query
    if (!answer) {
      throw new BoardUnavailableError(`Himalayas answered 404 for ${search}`);
    }
    return answer;
  }
}

function toAdapterJob(
  job: z.infer<typeof himalayasJob>,
  now: number,
): AdapterJob | null {
  // Expired jobs must go (their terms); left out, the sync closes them
  if (job.expiryDate && job.expiryDate < now) return null;
  return {
    externalId: job.guid,
    title: job.title,
    // Their terms: every Apply goes through applicationLink
    applyUrl: job.applicationLink,
    locationRaw: remoteIn(job.locationRestrictions ?? []),
    postedAt: job.pubDate ? new Date(job.pubDate * 1000) : null,
    contentHtml: job.description ?? '',
    companyName: job.companyName.trim(),
  };
}

// Every Himalayas job is remote; the restrictions say from where. The whole
// list is kept: the location rules (M4) look for my country in it, and the
// web app shortens it for display.
export function remoteIn(countries: string[]): string {
  return countries.length === 0
    ? 'Remote · Worldwide'
    : `Remote · ${countries.join(', ')}`;
}

const pause = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
