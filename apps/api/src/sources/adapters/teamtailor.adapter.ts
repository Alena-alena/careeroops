import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { collectJobs, toDate, withWorkMode } from './collect-jobs.js';
import { boardIdAsName } from './company-name.js';
import { getXml } from './http.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// Teamtailor's public RSS feed of a career site: every published job with
// its text, no key needed (the JSON API needs one). An unknown site
// answers 404. Only the site's teamtailor.com address is read: a company
// on its own domain (careers.example.com) is found through that address.
const feedUrl = (boardId: string) =>
  `https://${encodeURIComponent(boardId)}.teamtailor.com/jobs.rss`;
const JOBS_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;
const LISTS = ['item', 'tt:location'] as const;

const feed = z.object({
  rss: z.object({
    channel: z.object({
      title: z.string().optional(),
      item: z.array(z.unknown()).optional(),
    }),
  }),
});

const text = z.string().trim().min(1);

// Only the fields we use
const teamtailorJob = z.object({
  guid: text,
  title: text,
  link: z.url(),
  description: z.string().optional(),
  pubDate: z.string().optional(),
  // none, hybrid, fully or temporary
  remoteStatus: z.string().optional(),
  'tt:locations': z
    .union([
      z.literal(''),
      z.object({
        'tt:location': z.array(
          z.object({
            'tt:name': z.string().optional(),
            'tt:city': z.string().optional(),
            'tt:country': z.string().optional(),
          }),
        ),
      }),
    ])
    .optional(),
});

@Injectable()
export class TeamtailorAdapter implements SourceAdapter {
  readonly provider = 'teamtailor' as const;
  private readonly logger = new Logger(TeamtailorAdapter.name);

  async getBoard(boardId: string): Promise<BoardInfo | null> {
    // The board is a subdomain, which holds no dot: a guess like
    // "n8n.io" (BoardFinder) can't be one, and its address has no certificate
    if (boardId.includes('.')) return null;
    const answer = await getXml(
      feedUrl(boardId),
      feed,
      CHECK_TIMEOUT_MS,
      LISTS,
    );
    if (!answer) return null;
    const { title, item } = answer.rss.channel;
    // The channel's title is the company ("Teamtailor")
    return {
      name: title?.trim() || boardIdAsName(boardId),
      jobCount: item?.length ?? 0,
    };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    if (boardId.includes('.')) return null;
    const answer = await getXml(feedUrl(boardId), feed, JOBS_TIMEOUT_MS, LISTS);
    if (!answer) return null;
    return collectJobs(
      answer.rss.channel.item ?? [],
      teamtailorJob,
      toAdapterJob,
      boardId,
      this.logger,
    );
  }
}

function toAdapterJob(job: z.infer<typeof teamtailorJob>): AdapterJob {
  const locations = job['tt:locations']
    ? job['tt:locations']['tt:location']
    : [];
  // "Stockholm, Sweden": the city and country when given, else the name
  const places = locations
    .map(
      (l) =>
        [l['tt:city'], l['tt:country']].filter((v) => v?.trim()).join(', ') ||
        l['tt:name']?.trim() ||
        '',
    )
    .filter(Boolean);
  const mode = job.remoteStatus === 'fully' ? 'remote' : job.remoteStatus;
  return {
    externalId: job.guid,
    title: job.title,
    applyUrl: job.link,
    locationRaw: withWorkMode([...new Set(places)].join(' / ') || null, mode),
    postedAt: toDate(job.pubDate),
    // Escaped HTML in the feed, decoded by the parser
    contentHtml: job.description ?? '',
  };
}
