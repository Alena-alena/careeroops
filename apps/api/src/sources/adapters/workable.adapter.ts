import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate, withWorkMode } from './collect-jobs.js';
import { boardIdAsName } from './company-name.js';
import { getJson } from './http.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// Workable's public widget API, the one its embeddable job list uses: an
// account's published jobs, no key needed. details=true adds each job's
// text. An unknown account answers 404.
const API = 'https://apply.workable.com/api/v1/widget/accounts';
const JOBS_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;

const account = z.object({
  name: z.string().optional(),
  jobs: z.array(z.unknown()),
});

const text = z.string().trim().min(1);

// Only the fields we use
const workableJob = z.object({
  shortcode: text,
  title: text,
  url: z.url(),
  published_on: z.string().nullish(),
  created_at: z.string().nullish(),
  // Remote work is a flag apart from the place
  telecommuting: z.boolean().nullish(),
  city: z.string().nullish(),
  country: z.string().nullish(),
  locations: z
    .array(
      z.object({
        city: z.string().nullish(),
        country: z.string().nullish(),
        hidden: z.boolean().nullish(),
      }),
    )
    .nullish(),
  description: z.string().nullish(),
});

const url = (boardId: string, details: boolean) =>
  `${API}/${encodeURIComponent(boardId)}${details ? '?details=true' : ''}`;

@Injectable()
export class WorkableAdapter implements SourceAdapter {
  readonly provider = 'workable' as const;
  private readonly logger = new Logger(WorkableAdapter.name);

  async getBoard(boardId: string): Promise<BoardInfo | null> {
    const answer = await getJson(
      url(boardId, false),
      account,
      CHECK_TIMEOUT_MS,
    );
    if (!answer) return null;
    return {
      name: answer.name?.trim() || boardIdAsName(boardId),
      jobCount: answer.jobs.length,
    };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    const answer = await getJson(url(boardId, true), account, JOBS_TIMEOUT_MS);
    if (!answer) return null;
    return collectJobs(
      answer.jobs,
      workableJob,
      toAdapterJob,
      boardId,
      this.logger,
    );
  }
}

function toAdapterJob(job: z.infer<typeof workableJob>): AdapterJob {
  const place = (city?: string | null, country?: string | null) =>
    [city, country].filter((v) => v?.trim()).join(', ');
  const listed = (job.locations ?? [])
    .filter((l) => !l.hidden)
    .map((l) => place(l.city, l.country))
    .filter(Boolean);
  const places = listed.length ? listed : [place(job.city, job.country)];
  return {
    externalId: job.shortcode,
    title: job.title,
    applyUrl: job.url,
    locationRaw: withWorkMode(
      [...new Set(places.filter(Boolean))].join(' / ') || null,
      job.telecommuting ? 'remote' : null,
    ),
    postedAt: toDate(job.published_on ?? job.created_at),
    contentHtml: job.description ?? '',
  };
}
