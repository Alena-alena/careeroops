import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { getJson } from './http.js';
import {
  hasWords,
  MAX_SEARCH_JOBS,
  remoteFrom,
  tooWide,
} from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Remotive, remote jobs. A source is a search ("search=react",
// "category=software-dev"). Its public API ignores both today (1 Dec 2026:
// every query answers the same few dozen newest jobs), so they are our own
// filter over that answer: search's words all in the title or tags, the
// category the job's own. Its terms (github.com/remotive-com/remote-jobs-api): link to the job on
// Remotive and name it as the source, at most 4 requests a day (the radar
// reads once a day), and its jobs show 24 hours after they are posted.
const API = 'https://remotive.com/api/remote-jobs';
export const REMOTIVE = 'Remotive';
const TIMEOUT_MS = 15_000;

const answer = z.object({ jobs: z.array(z.unknown()) });

const remotiveJob = z.object({
  id: z.union([z.number(), z.string()]),
  // The job's page on Remotive: the link its terms ask for
  url: z.url(),
  title: z.string(),
  company_name: z.string(),
  publication_date: z.string().nullish(),
  // "Worldwide", "Europe", "USA, Canada"…
  candidate_required_location: z.string().nullish(),
  description: z.string().nullish(),
  // "Software Development"
  category: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
});
type RemotiveJob = z.infer<typeof remotiveJob>;

// "Software Development" is the category software-dev
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function matches(job: RemotiveJob, search: URLSearchParams): boolean {
  const category = search.get('category');
  if (
    category &&
    !slug(job.category ?? '').startsWith(
      category.replace(/-dev$/, '-development'),
    )
  ) {
    return false;
  }
  return hasWords(
    `${job.title} ${(job.tags ?? []).join(' ')}`,
    search.get('search'),
  );
}

@Injectable()
export class RemotiveAdapter implements SourceAdapter {
  readonly provider = 'remotive' as const;
  private readonly logger = new Logger(RemotiveAdapter.name);

  async getBoard(search: string): Promise<BoardInfo | null> {
    return { name: REMOTIVE, jobCount: (await this.matching(search)).length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const jobs = await this.matching(search);
    if (jobs.length > MAX_SEARCH_JOBS) throw tooWide(REMOTIVE, jobs.length);
    return jobs;
  }

  private async matching(search: string): Promise<AdapterJob[]> {
    const filter = new URLSearchParams(search);
    return collectJobs(
      await this.read(search),
      remotiveJob,
      (job) =>
        !matches(job, filter)
          ? null
          : {
              externalId: job.url,
              title: job.title,
              applyUrl: job.url,
              locationRaw: remoteFrom(job.candidate_required_location),
              postedAt: toDate(job.publication_date),
              contentHtml: job.description ?? '',
              companyName: job.company_name.trim(),
            },
      `remotive ${search}`,
      this.logger,
    );
  }

  private async read(search: string): Promise<unknown[]> {
    const body = await getJson(`${API}?${search}`, answer, TIMEOUT_MS);
    if (!body)
      throw new BoardUnavailableError(`Remotive answered 404 for ${search}`);
    return body.jobs;
  }
}
