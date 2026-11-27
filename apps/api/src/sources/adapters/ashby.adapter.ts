import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate, withWorkMode } from './collect-jobs.js';
import { boardIdAsName } from './company-name.js';
import { getJson, pageTitle } from './http.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// Ashby's public job board API: every listed job of an organization, no key
// needed. An unknown board answers 404.
const API = 'https://api.ashbyhq.com/posting-api/job-board';
const PAGE = 'https://jobs.ashbyhq.com';
const JOBS_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;
const TITLE_TIMEOUT_MS = 5_000;

const boardAnswer = z.object({ jobs: z.array(z.unknown()) });

// Only the fields we use; Ashby sends many more
const ashbyJob = z.object({
  id: z.string(),
  title: z.string(),
  jobUrl: z.url(),
  location: z.string().nullish(),
  secondaryLocations: z.array(z.object({ location: z.string() })).nullish(),
  publishedAt: z.string().nullish(),
  // Unlisted jobs are reachable by link only: not part of the board
  isListed: z.boolean().nullish(),
  descriptionHtml: z.string().nullish(),
  // Remote, Hybrid or OnSite; the location field holds only the place
  workplaceType: z.string().nullish(),
  isRemote: z.boolean().nullish(),
});

@Injectable()
export class AshbyAdapter implements SourceAdapter {
  readonly provider = 'ashby' as const;
  private readonly logger = new Logger(AshbyAdapter.name);

  async getBoard(boardId: string): Promise<BoardInfo | null> {
    const jobs = await this.fetchJobs(boardId, CHECK_TIMEOUT_MS);
    if (!jobs) return null;
    // The API has no company name; the public board page's title has it
    // ("OpenAI Jobs")
    const title = await pageTitle(
      `${PAGE}/${encodeURIComponent(boardId)}`,
      TITLE_TIMEOUT_MS,
    );
    const name = title?.replace(/\s+Jobs$/i, '').trim();
    return { name: name || boardIdAsName(boardId), jobCount: jobs.length };
  }

  async fetchJobs(
    boardId: string,
    timeoutMs = JOBS_TIMEOUT_MS,
  ): Promise<AdapterJob[] | null> {
    const answer = await getJson(
      `${API}/${encodeURIComponent(boardId)}`,
      boardAnswer,
      timeoutMs,
    );
    if (!answer) return null;
    return collectJobs(
      answer.jobs,
      ashbyJob,
      toAdapterJob,
      boardId,
      this.logger,
    );
  }
}

function toAdapterJob(job: z.infer<typeof ashbyJob>): AdapterJob | null {
  if (job.isListed === false) return null;
  const locations = [
    job.location,
    ...(job.secondaryLocations ?? []).map((l) => l.location),
  ].filter(Boolean);
  return {
    externalId: job.id,
    title: job.title,
    applyUrl: job.jobUrl,
    locationRaw: withWorkMode(
      locations.join(' / ') || null,
      job.workplaceType ?? (job.isRemote ? 'Remote' : null),
    ),
    postedAt: toDate(job.publishedAt),
    contentHtml: job.descriptionHtml ?? '',
  };
}
