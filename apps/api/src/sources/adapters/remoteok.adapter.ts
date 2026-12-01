import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { getJson } from './http.js';
import { remoteFrom } from './search-feed.js';
import {
  BoardUnavailableError,
  type AdapterJob,
  type BoardInfo,
  type SourceAdapter,
} from './source-adapter.js';

// Remote OK. A source is one tag ("tag=react"); the answer is the newest
// jobs with it, a few dozen at most, so no paging and no width limit. The
// first element is its terms, not a job: link to the job on Remote OK
// (followed, no nofollow) and name it as the source, or lose API access.
const API = 'https://remoteok.com/api';
export const REMOTE_OK = 'Remote OK';
const TIMEOUT_MS = 15_000;

const answer = z.array(z.unknown());

const remoteOkJob = z.object({
  id: z.union([z.number(), z.string()]),
  // The job's page on Remote OK: the link its terms ask for
  url: z.url(),
  position: z.string(),
  company: z.string(),
  // Free text: "Worldwide", "Europe", "Poland", often empty
  location: z.string().nullish(),
  date: z.string().nullish(),
  description: z.string().nullish(),
});

@Injectable()
export class RemoteOkAdapter implements SourceAdapter {
  readonly provider = 'remoteok' as const;
  private readonly logger = new Logger(RemoteOkAdapter.name);

  async getBoard(search: string): Promise<BoardInfo | null> {
    return { name: REMOTE_OK, jobCount: (await this.read(search)).length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    return collectJobs(
      await this.read(search),
      remoteOkJob,
      (job) => ({
        externalId: job.url,
        title: job.position,
        applyUrl: job.url,
        locationRaw: remoteFrom(job.location),
        postedAt: toDate(job.date),
        contentHtml: job.description ?? '',
        companyName: job.company.trim(),
      }),
      `remoteok ${search}`,
      this.logger,
    );
  }

  // The jobs, without the terms that come first
  private async read(search: string): Promise<unknown[]> {
    const body = await getJson(`${API}?${search}`, answer, TIMEOUT_MS);
    if (!body)
      throw new BoardUnavailableError(`Remote OK answered 404 for ${search}`);
    return body.filter(
      (item) => typeof item === 'object' && item !== null && 'position' in item,
    );
  }
}
