import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate, withWorkMode } from './collect-jobs.js';
import { getJson } from './http.js';
import { MAX_SEARCH_JOBS, pause, tooWide } from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Workable's public job search (jobs.workable.com): every job on every
// Workable board, by words and a place, no key. A source is a search
// ("query=react&location=poland"), read 20 at a time with the token of the
// next page. It reaches the software houses and staffing firms of the
// Polish market whose own widget lists nothing (Intetics, Akvelon). Its
// robots.txt allows the API; each job links to its page on Workable, which
// names Workable as the source.
const API = 'https://jobs.workable.com/api/v1/jobs';
export const WORKABLE_SEARCH = 'Workable';
const TIMEOUT_MS = 15_000;
const PAGE_PAUSE_MS = 1_000;

const searchAnswer = z.object({
  totalSize: z.number(),
  nextPageToken: z.string().nullish(),
  jobs: z.array(z.unknown()),
});

// Only the fields we use
const workableJob = z.object({
  id: z.string(),
  title: z.string(),
  // The job's page on jobs.workable.com
  url: z.url(),
  description: z.string().nullish(),
  requirementsSection: z.string().nullish(),
  benefitsSection: z.string().nullish(),
  // "TELECOMMUTE" for remote, then "Warsaw, Masovian Voivodeship, Poland"
  locations: z.array(z.string()).nullish(),
  // remote, hybrid, on_site
  workplace: z.string().nullish(),
  created: z.string().nullish(),
  company: z.object({ title: z.string() }),
});

@Injectable()
export class WorkableSearchAdapter implements SourceAdapter {
  readonly provider = 'workable_search' as const;
  private readonly logger = new Logger(WorkableSearchAdapter.name);
  // Tests set 0: no real waiting between pages
  pagePauseMs = PAGE_PAUSE_MS;

  // A search always "exists"; jobCount tells how wide it is
  async getBoard(search: string): Promise<BoardInfo | null> {
    const first = await this.page(search, null);
    return { name: WORKABLE_SEARCH, jobCount: first.totalSize };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const first = await this.page(search, null);
    if (first.totalSize > MAX_SEARCH_JOBS) {
      throw tooWide(WORKABLE_SEARCH, first.totalSize);
    }
    const raw = [...first.jobs];
    // Every page until there is no next one; a few past the count at most,
    // as a job published meanwhile moves the rest along
    let token = first.nextPageToken;
    const lastPage = Math.ceil(first.totalSize / 20) + 2;
    for (let n = 2; token && n <= lastPage; n++) {
      await pause(this.pagePauseMs);
      const next = await this.page(search, token);
      raw.push(...next.jobs);
      token = next.nextPageToken;
    }
    return collectJobs(
      raw,
      workableJob,
      toAdapterJob,
      `workable search ${search}`,
      this.logger,
    );
  }

  private async page(search: string, token: string | null | undefined) {
    const answer = await getJson(
      `${API}?${search}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`,
      searchAnswer,
      TIMEOUT_MS,
    );
    if (!answer) {
      throw new BoardUnavailableError(`Workable answered 404 for ${search}`);
    }
    return answer;
  }
}

export function toAdapterJob(job: z.infer<typeof workableJob>): AdapterJob {
  const places = (job.locations ?? []).filter((l) => l !== 'TELECOMMUTE');
  const remote =
    job.workplace === 'remote' || (job.locations ?? []).includes('TELECOMMUTE');
  return {
    externalId: job.id,
    title: job.title,
    applyUrl: job.url,
    locationRaw: withWorkMode(
      places.join(' / ') || null,
      remote ? 'remote' : job.workplace,
    ),
    postedAt: toDate(job.created),
    contentHtml: [
      job.description ?? '',
      job.requirementsSection ?? '',
      job.benefitsSection ?? '',
    ].join('\n'),
    companyName: job.company.title.trim(),
  };
}
