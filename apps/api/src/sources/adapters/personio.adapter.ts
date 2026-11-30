import { Injectable, Logger } from '@nestjs/common';
import { escapeUTF8 } from 'entities';
import { z } from 'zod';
import { collectJobs, toDate } from './collect-jobs.js';
import { boardIdAsName } from './company-name.js';
import { getXml, pageTitle } from './http.js';
import type { AdapterJob, BoardInfo, SourceAdapter } from './source-adapter.js';

// Personio's public XML feed: every open position of a company, text
// included, no key needed. It is the feed Personio documents for job
// boards and career-site integrations. An unknown company answers 404.
// The same board also answers on .jobs.personio.com; links to either are
// read as one board (board-link.ts).
const host = (boardId: string) =>
  `https://${encodeURIComponent(boardId)}.jobs.personio.de`;
const JOBS_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;
const TITLE_TIMEOUT_MS = 5_000;
// The elements that repeat, kept as arrays even when there is one
const LISTS = ['position', 'office', 'jobDescription'] as const;

// Without ?language: each position in the language it was written in.
// ?language=en drops the text of a position written only in German
const feedUrl = (boardId: string) => `${host(boardId)}/xml`;

// <workzag-jobs> with no <position> parses as an empty string
const feed = z.object({
  'workzag-jobs': z.union([
    z.literal(''),
    z.object({ position: z.array(z.unknown()).optional() }),
  ]),
});

const text = z.string().trim().min(1);

// Only the fields we use
const personioJob = z.object({
  id: text,
  name: text,
  office: z.array(z.string()).optional(),
  additionalOffices: z
    .union([z.literal(''), z.object({ office: z.array(z.string()) })])
    .optional(),
  subcompany: z.string().optional(),
  jobDescriptions: z
    .union([
      z.literal(''),
      z.object({
        jobDescription: z.array(
          z.object({
            name: z.string().optional(),
            value: z.string().optional(),
          }),
        ),
      }),
    ])
    .optional(),
  createdAt: z.string().optional(),
});

function positions(answer: z.infer<typeof feed>): unknown[] {
  const root = answer['workzag-jobs'];
  return root === '' ? [] : (root.position ?? []);
}

@Injectable()
export class PersonioAdapter implements SourceAdapter {
  readonly provider = 'personio' as const;
  private readonly logger = new Logger(PersonioAdapter.name);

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
    const jobs = positions(answer);
    // The feed has no company field. The career page's title names it
    // ("Jobs bei ottonova Holding AG"); without one, the legal entity most
    // positions give (one company may post as several of them)
    const title = await pageTitle(host(boardId), TITLE_TIMEOUT_MS);
    return {
      name: titleCompany(title) ?? companyName(jobs) ?? boardIdAsName(boardId),
      jobCount: jobs.length,
    };
  }

  async fetchJobs(boardId: string): Promise<AdapterJob[] | null> {
    if (boardId.includes('.')) return null;
    const answer = await getXml(feedUrl(boardId), feed, JOBS_TIMEOUT_MS, LISTS);
    if (!answer) return null;
    return collectJobs(
      positions(answer),
      personioJob,
      (job) => toAdapterJob(job, boardId),
      boardId,
      this.logger,
    );
  }
}

const LEGAL_FORM =
  /[\s,]+(holding|se|ag|gmbh|kg|ug|ltd|limited|inc|llc|plc|b\.?v\.?|n\.?v\.?|s\.?a\.?|s\.?l\.?|sp\.? z o\.?o\.?|oy|ab|a\/s|aps|as)\.?(\s*&\s*co\.?)?$/i;

// A company's name without its legal form or an internal code:
// "Personio SE & Co. KG" -> "Personio", "ottonova Holding AG - 9680" ->
// "ottonova". "SE & Co. KG" is two forms in a row, hence the loop
export function withoutLegalForm(entity: string): string {
  let name = entity.trim().replace(/\s+-\s+\d+$/, '');
  for (let i = 0; i < 3 && LEGAL_FORM.test(name); i++) {
    name = name.replace(LEGAL_FORM, '').trim();
  }
  return name;
}

// The company in a career page's title, "Jobs bei ottonova Holding AG" or
// "Jobs at tado GmbH"; null for any other title ("Page Not Found")
export function titleCompany(title: string | null): string | null {
  const match = title
    ? /^(?:jobs|stellenangebote|karriere|careers)\s+(?:at|bei|chez|en|bij|w|presso)\s+(.+)$/i.exec(
        title.trim(),
      )
    : null;
  return match ? withoutLegalForm(match[1]) || null : null;
}

// The name most positions give as their entity, without its legal form.
// Null with no positions.
export function companyName(positions: unknown[]): string | null {
  const counts = new Map<string, number>();
  for (const p of positions) {
    const entity = personioJob.shape.subcompany.safeParse(
      (p as { subcompany?: unknown } | null)?.subcompany,
    ).data;
    const name = entity ? withoutLegalForm(entity) : '';
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function toAdapterJob(
  job: z.infer<typeof personioJob>,
  boardId: string,
): AdapterJob {
  const extra = job.additionalOffices ? job.additionalOffices.office : [];
  const offices = [...new Set([...(job.office ?? []), ...extra])].filter((o) =>
    o.trim(),
  );
  const sections = job.jobDescriptions
    ? job.jobDescriptions.jobDescription
    : [];
  return {
    externalId: job.id,
    title: job.name,
    applyUrl: `${host(boardId)}/job/${encodeURIComponent(job.id)}`,
    // "Remote" is an office in Personio when a company offers it
    locationRaw: offices.join(' / ') || null,
    postedAt: toDate(job.createdAt),
    // Sections are a heading and its HTML; the heading is plain text
    contentHtml: sections
      .map(
        (s) =>
          (s.name ? `<h3>${escapeUTF8(s.name)}</h3>` : '') + (s.value ?? ''),
      )
      .join('\n'),
  };
}
