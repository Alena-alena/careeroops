import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { getXml } from './http.js';
import {
  hasWords,
  MAX_SEARCH_JOBS,
  remoteFrom,
  tooWide,
} from './search-feed.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// We Work Remotely, remote jobs. No API: an RSS feed per category. A source
// is a category, with keywords as our own filter over its feed
// ("category=remote-front-end-programming-jobs&q=react"): every word must be
// in the title or the skills. A job's link is its page on the site, which
// names it as the source.
const SITE = 'https://weworkremotely.com';
export const WE_WORK_REMOTELY = 'We Work Remotely';
const TIMEOUT_MS = 15_000;

const feed = z.object({
  rss: z.object({
    channel: z.object({ item: z.array(z.unknown()).nullish() }),
  }),
});

const wwrJob = z.object({
  // "Company: Job title"
  title: z.string(),
  link: z.url(),
  // "Anywhere in the World", "Europe Only", "USA Only"…
  region: z.string().nullish(),
  skills: z.string().nullish(),
  description: z.string().nullish(),
  pubDate: z.string().nullish(),
  expires_at: z.string().nullish(),
});

@Injectable()
export class WeWorkRemotelyAdapter implements SourceAdapter {
  readonly provider = 'weworkremotely' as const;
  private readonly logger = new Logger(WeWorkRemotelyAdapter.name);

  async getBoard(search: string): Promise<BoardInfo | null> {
    const jobs = await this.matching(search);
    return jobs && { name: WE_WORK_REMOTELY, jobCount: jobs.length };
  }

  async fetchJobs(search: string): Promise<AdapterJob[] | null> {
    const jobs = await this.matching(search);
    if (jobs && jobs.length > MAX_SEARCH_JOBS) {
      throw tooWide(WE_WORK_REMOTELY, jobs.length);
    }
    return jobs;
  }

  // null: no such category
  private async matching(search: string): Promise<AdapterJob[] | null> {
    const params = new URLSearchParams(search);
    const category = params.get('category');
    if (!category) return null;
    const body = await getXml(
      `${SITE}/categories/${encodeURIComponent(category)}.rss`,
      feed,
      TIMEOUT_MS,
      ['item'],
    );
    if (!body) return null;
    const q = params.get('q');
    return collectJobs(
      body.rss.channel.item ?? [],
      wwrJob,
      (job) => {
        const [company, ...rest] = job.title.split(': ');
        const title = rest.length ? rest.join(': ') : job.title;
        if (!hasWords(`${title} ${job.skills ?? ''}`, q)) return null;
        return {
          externalId: job.link,
          title,
          applyUrl: job.link,
          locationRaw: remoteFrom(
            job.region
              ?.replace(/^Anywhere in the World$/i, 'Worldwide')
              .replace(/ Only$/i, ''),
          ),
          postedAt: toDate(job.pubDate),
          contentHtml: job.description ?? '',
          companyName: rest.length ? company.trim() : WE_WORK_REMOTELY,
          expiresAt: toDate(job.expires_at) ?? undefined,
        };
      },
      `weworkremotely ${search}`,
      this.logger,
    );
  }
}
