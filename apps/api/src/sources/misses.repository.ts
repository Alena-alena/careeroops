import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { sourceMisses } from '../db/schema.js';
import { AGGREGATORS, type Provider } from './board-link.js';
import type { InspectResult } from './sources.service.js';

type MissResult = Extract<
  InspectResult,
  { status: 'not_found' | 'unsupported' | 'unavailable' | 'aggregator' }
>;

export type SourceMiss = {
  id: number;
  input: string;
  status: MissResult['status'];
  provider: Provider | null;
  boardId: string | null;
  detail: string | null;
  times: number;
  firstSeenAt: Date;
  lastCheckedAt: Date;
  // Open jobs of a company by this name that a job-site search already
  // brings in: what I may get without its own board
  viaSearches: number;
  // That company's name as the job-site search writes it, to find its jobs
  viaName: string | null;
};

const MISSES: ReadonlySet<string> = new Set([
  'not_found',
  'unsupported',
  'unavailable',
  'aggregator',
]);

// A page of a job site the radar reads isn't kept: it is added as a search
export const isMiss = (r: InspectResult): r is MissResult =>
  MISSES.has(r.status) && !(r.status === 'aggregator' && r.supported);

// One row per line however it was typed: "Vercel " and "vercel" are one
const inputKey = (input: string) => input.trim().toLowerCase();

// A legal form at the end of a name: "Netlify, Inc." is Netlify
const LEGAL_FORM =
  /[\s,.]+(inc|llc|ltd|limited|gmbh|ag|sa|sas|bv|corp|corporation|co|company|plc|sp\.? ?z\.? ?o\.? ?o)\.?$/i;

// Letters and digits only, lower case, without a legal form: how a line and
// a company's name are compared ("Scale AI", "scale-ai", "ScaleAI Inc." are one)
export const nameKey = (s: string) =>
  s
    .trim()
    .replace(LEGAL_FORM, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

// The company a line most likely names: a board's id, a site's main label
// (careers.stripe.com is stripe), or the name as typed
export function companyOf(
  miss: Pick<SourceMiss, 'input' | 'provider' | 'boardId'>,
): string {
  if (miss.boardId && miss.provider && !AGGREGATORS.includes(miss.provider)) {
    return nameKey(miss.boardId);
  }
  const text = miss.input.trim();
  const host = /^(https?:\/\/)?([^\s/]+\.[a-z]{2,})(\/|$)/i.exec(text)?.[2];
  if (host) {
    const labels = host
      .toLowerCase()
      .replace(/^www\./, '')
      .split('.');
    return nameKey(labels.length > 1 ? labels[labels.length - 2] : labels[0]);
  }
  return nameKey(text);
}

@Injectable()
export class MissesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // A line the check couldn't add: a new row, or the same one checked again
  async record(input: string, result: MissResult): Promise<void> {
    const values = {
      input: input.trim(),
      inputKey: inputKey(input),
      status: result.status,
      provider: 'provider' in result ? result.provider : null,
      boardId: 'boardId' in result ? result.boardId : null,
      detail: result.status === 'aggregator' ? result.name : null,
    };
    await this.db
      .insert(sourceMisses)
      .values(values)
      .onConflictDoUpdate({
        target: sourceMisses.inputKey,
        set: {
          ...values,
          times: sql`${sourceMisses.times} + 1`,
          lastCheckedAt: sql`now()`,
        },
      });
  }

  // The line found its board (or was added): no longer a miss
  async clear(input: string): Promise<void> {
    await this.db
      .delete(sourceMisses)
      .where(eq(sourceMisses.inputKey, inputKey(input)));
  }

  async remove(id: number): Promise<boolean> {
    const rows = await this.db
      .delete(sourceMisses)
      .where(eq(sourceMisses.id, id))
      .returning({ id: sourceMisses.id });
    return rows.length > 0;
  }

  // Newest check first, each with the open jobs a job-site search already
  // brings in from a company of that name
  async list(): Promise<SourceMiss[]> {
    const rows = await this.db
      .select()
      .from(sourceMisses)
      .orderBy(desc(sourceMisses.lastCheckedAt), desc(sourceMisses.id));
    // Open jobs a job-site search brings in, per employer, compared by
    // nameKey in code: the same rule for the line and the company's name
    const { rows: employers } = await this.db.execute<{
      name: string;
      jobs: number;
    }>(sql`
      select c.name, count(*)::int as jobs
      from jobs j
      join companies c on c.id = j.company_id
      join sources s on s.id = j.source_id
      where s.provider in (${sql.join(
        AGGREGATORS.map((p) => sql`${p}`),
        sql`, `,
      )})
        and j.closed_at is null
      group by c.name
    `);
    const counts = new Map<string, { jobs: number; name: string }>();
    for (const e of employers) {
      const k = nameKey(e.name);
      const seen = counts.get(k);
      counts.set(k, {
        jobs: (seen?.jobs ?? 0) + e.jobs,
        name: seen?.name ?? e.name,
      });
    }
    return rows.map(({ inputKey: _key, ...r }) => ({
      ...r,
      viaSearches: counts.get(companyOf(r))?.jobs ?? 0,
      viaName: counts.get(companyOf(r))?.name ?? null,
    }));
  }
}
