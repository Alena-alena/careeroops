import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { escapeUTF8 } from 'entities';
import { collectJobs, toDate, withWorkMode } from './collect-jobs.js';
import { boardIdAsName } from './company-name.js';
import { getJson, pageTitle } from './http.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// Lever's public postings API: every open job of a site, no key needed.
// An unknown site answers 404 {"ok":false,"error":"Document not found"}.
// Lever's EU instance is the same API on its own hosts (LeverEuAdapter)
const HOSTS = {
  lever: {
    api: 'https://api.lever.co/v0/postings',
    page: 'https://jobs.lever.co',
  },
  lever_eu: {
    api: 'https://api.eu.lever.co/v0/postings',
    page: 'https://jobs.eu.lever.co',
  },
} as const;
// The whole list comes in one answer, text included (Palantir: ~300 jobs)
const JOBS_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;
const TITLE_TIMEOUT_MS = 5_000;

const listAnswer = z.array(z.unknown());

// Only the fields we use; Lever sends many more
const leverJob = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: z.url(),
  createdAt: z.number().nullish(),
  categories: z
    .object({
      location: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    })
    .nullish(),
  description: z.string().nullish(),
  // The posting's sections: a heading and its <li> items
  lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
  additional: z.string().nullish(),
  // remote, hybrid, onsite or unspecified; categories hold only the place
  workplaceType: z.string().nullish(),
});

@Injectable()
export class LeverAdapter implements SourceAdapter {
  readonly provider: 'lever' | 'lever_eu' = 'lever';
  private readonly logger = new Logger(LeverAdapter.name);

  async getBoard(boardId: string): Promise<BoardInfo | null> {
    const id = encodeURIComponent(boardId);
    const jobs = await getJson(
      `${HOSTS[this.provider].api}/${id}?mode=json`,
      listAnswer,
      CHECK_TIMEOUT_MS,
    );
    if (!jobs) return null;
    // The API has no company name; the public board page's title is it
    // ("Palantir Technologies")
    const title = await pageTitle(
      `${HOSTS[this.provider].page}/${id}`,
      TITLE_TIMEOUT_MS,
    );
    return { name: title ?? boardIdAsName(boardId), jobCount: jobs.length };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    const id = encodeURIComponent(boardId);
    const answer = await getJson(
      `${HOSTS[this.provider].api}/${id}?mode=json`,
      listAnswer,
      JOBS_TIMEOUT_MS,
    );
    if (!answer) return null;
    return collectJobs(answer, leverJob, toAdapterJob, boardId, this.logger);
  }
}

function toAdapterJob(job: z.infer<typeof leverJob>): AdapterJob {
  const locations = job.categories?.allLocations?.length
    ? job.categories.allLocations
    : [job.categories?.location].filter(Boolean);
  return {
    externalId: job.id,
    title: job.text,
    // The posting page, like Greenhouse's absolute_url; /apply is one click on
    applyUrl: job.hostedUrl,
    locationRaw: withWorkMode(locations.join(' / ') || null, job.workplaceType),
    // Lever's public API has no publish date, only when the posting was
    // created, which can be some days earlier. Still closer than our own
    // first_seen_at, which after a board's first sync says "today" for all.
    postedAt: toDate(job.createdAt),
    // Lever splits a posting into an intro, sections and a closing part:
    // put them back together in reading order
    contentHtml: [
      job.description ?? '',
      ...(job.lists ?? []).map(
        // The heading is plain text: escaped, so "R&D" or "<must>" stay text
        (list) => `<h3>${escapeUTF8(list.text)}</h3><ul>${list.content}</ul>`,
      ),
      job.additional ?? '',
    ].join('\n'),
  };
}

// A board on Lever's EU instance (jobs.eu.lever.co): XTB, Creatio. The US
// API answers 404 for it
@Injectable()
export class LeverEuAdapter extends LeverAdapter {
  override readonly provider = 'lever_eu' as const;
}
