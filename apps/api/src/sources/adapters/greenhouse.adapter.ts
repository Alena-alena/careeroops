import { Injectable, Logger } from '@nestjs/common';
import { decodeHTML } from 'entities';
import { z } from 'zod';
import { getJson } from './http.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

const API = 'https://boards-api.greenhouse.io/v1/boards';
// The board and the job list without text are small and fast
const CHECK_TIMEOUT_MS = 10_000;
// With content=true a large board is ~10 MB (Databricks: 882 jobs, 1.2 s)
const JOBS_TIMEOUT_MS = 30_000;

const boardAnswer = z.object({ name: z.string() });
// The job list is checked loosely here, and each job on its own in fetchJobs:
// one odd job is skipped instead of failing the whole board
const jobListAnswer = z.object({ jobs: z.array(z.unknown()) });

// Only the fields we use; Greenhouse sends many more
const greenhouseJob = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.url(),
  location: z.object({ name: z.string() }).nullish(),
  first_published: z.string().nullish(),
  updated_at: z.string(),
  content: z.string().nullish(),
});

@Injectable()
export class GreenhouseAdapter implements SourceAdapter {
  readonly provider = 'greenhouse' as const;
  private readonly logger = new Logger(GreenhouseAdapter.name);

  async getBoard(boardId: string): Promise<BoardInfo | null> {
    const id = encodeURIComponent(boardId);
    // One after the other: a board that doesn't exist is answered by its 404
    // alone, even if the jobs endpoint would have timed out
    const board = await getJson(`${API}/${id}`, boardAnswer, CHECK_TIMEOUT_MS);
    if (!board) return null;
    const jobs = await getJson(
      `${API}/${id}/jobs`,
      jobListAnswer,
      CHECK_TIMEOUT_MS,
    );
    if (!jobs) return null;
    return { name: board.name, jobCount: jobs.jobs.length };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    const id = encodeURIComponent(boardId);
    // content=true adds each job's description; without it there is no text
    const answer = await getJson(
      `${API}/${id}/jobs?content=true`,
      jobListAnswer,
      JOBS_TIMEOUT_MS,
    );
    if (!answer) return null;

    // Keyed by externalId: a job listed twice reaches ingestion once, and one
    // upsert can't hit the same row twice
    const jobs = new Map<string, AdapterJob>();
    let skipped = 0;
    for (const raw of answer.jobs) {
      const parsed = greenhouseJob.safeParse(raw);
      if (!parsed.success) {
        skipped++;
        continue;
      }
      const job = toAdapterJob(parsed.data);
      if (!jobs.has(job.externalId)) jobs.set(job.externalId, job);
    }

    // Jobs came back but none could be read: the format changed. An empty
    // list here would make the sync close every job of the company.
    if (answer.jobs.length > 0 && jobs.size === 0) {
      throw new BoardUnavailableError(
        `${boardId}: none of ${answer.jobs.length} jobs has the expected shape`,
      );
    }
    if (skipped > 0) {
      this.logger.warn(
        `${boardId}: skipped ${skipped} jobs of unexpected shape`,
      );
    }
    return [...jobs.values()];
  }
}

function toAdapterJob(job: z.infer<typeof greenhouseJob>): AdapterJob {
  // first_published is when the job went live; updated_at changes on every
  // edit, so it is only a fallback for jobs published before the field existed
  const posted = new Date(job.first_published ?? job.updated_at);
  return {
    externalId: String(job.id),
    title: job.title,
    applyUrl: job.absolute_url,
    locationRaw: job.location?.name ?? null,
    postedAt: Number.isNaN(posted.getTime()) ? null : posted,
    // Greenhouse escapes its HTML once more ("&lt;p&gt;"): undo that here,
    // so every adapter hands over plain HTML
    contentHtml: decodeHTML(job.content ?? ''),
  };
}
