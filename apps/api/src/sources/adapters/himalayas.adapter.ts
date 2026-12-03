import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs } from './collect-jobs.js';
import { getJson } from './http.js';
import { MAX_SEARCH_JOBS, pause } from './search-feed.js';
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
// The width limit every aggregator search shares: 15 pages, read ~1 s apart
export { MAX_SEARCH_JOBS };
// Every request to himalayas.app, from any search, at least this far apart:
// a radar run reads 30 searches one after another, and at 1 s Himalayas
// answered 429 to several of them every day (3 Dec 2026)
const PAGE_PAUSE_MS = 3_000;
const TIMEOUT_MS = 15_000;
// On 429: wait as long as it asks (or WAIT_429_MS when it doesn't say, at
// most MAX_WAIT_MS), then ask again, up to TRIES_429 times in all
const WAIT_429_MS = 20_000;
const MAX_WAIT_MS = 60_000;
const TRIES_429 = 3;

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
  // Tests set 0: no real waiting between requests
  pagePauseMs = PAGE_PAUSE_MS;
  wait429Ms = WAIT_429_MS;
  // When the last request may go out at the earliest, and the queue of
  // requests waiting for their turn: one adapter serves every Himalayas
  // source, so the spacing holds across searches
  private nextAt = 0;
  private queue: Promise<unknown> = Promise.resolve();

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
      const next = await this.page(search, n);
      if (next.jobs.length === 0) break;
      raw.push(...next.jobs);
    }
    return collectJobs(
      raw,
      himalayasJob,
      toAdapterJob,
      `himalayas ${search}`,
      this.logger,
    );
  }

  // One request in its turn: after the one before it, pagePauseMs later
  private paced<T>(request: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(async () => {
      await pause(Math.max(0, this.nextAt - Date.now()));
      try {
        return await request();
      } finally {
        this.nextAt = Date.now() + this.pagePauseMs;
      }
    });
    // The next waits for this one, whether it worked or not
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private async page(search: string, n: number) {
    // Newest first, so the pages stay in the same order between requests
    const url = `${API}?${search}&sort=recent&page=${n}`;
    let answer: z.infer<typeof searchAnswer> | null = null;
    for (let tryNo = 1; ; tryNo++) {
      try {
        answer = await this.paced(() => getJson(url, searchAnswer, TIMEOUT_MS));
        break;
      } catch (err) {
        const limited =
          err instanceof BoardUnavailableError && err.http?.status === 429;
        if (!limited || tryNo >= TRIES_429) throw err;
        const wait = Math.min(
          err.http?.retryAfterMs ?? this.wait429Ms,
          MAX_WAIT_MS,
        );
        this.logger.warn(
          `Himalayas asked to slow down (${search}, page ${n}): waiting ${Math.round(wait / 1000)} s`,
        );
        // Everyone waits: the next request in the queue goes after this
        this.nextAt = Math.max(this.nextAt, Date.now() + wait);
      }
    }
    // The search endpoint never answers 404 for a real query
    if (!answer) {
      throw new BoardUnavailableError(`Himalayas answered 404 for ${search}`);
    }
    return answer;
  }
}

function toAdapterJob(job: z.infer<typeof himalayasJob>): AdapterJob {
  return {
    externalId: job.guid,
    title: job.title,
    // Their terms: every Apply goes through applicationLink
    applyUrl: job.applicationLink,
    locationRaw: remoteIn(job.locationRestrictions ?? []),
    postedAt: job.pubDate ? new Date(job.pubDate * 1000) : null,
    contentHtml: job.description ?? '',
    companyName: job.companyName.trim(),
    // Their terms: an expired job must go. Passed on, not dropped: missing
    // from the list, it would stay open for three syncs
    expiresAt: job.expiryDate ? new Date(job.expiryDate * 1000) : undefined,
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
