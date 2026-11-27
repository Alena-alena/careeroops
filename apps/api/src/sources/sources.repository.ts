import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, desc, eq, notExists, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import {
  applications,
  companies,
  ingestRuns,
  jobs,
  sources,
} from '../db/schema.js';
import type { Env } from '../config/env.js';
import type { BoardLink } from './board-link.js';

// What the API returns for a source: the board plus its company's name
export type SourceView = {
  id: number;
  provider: BoardLink['provider'];
  boardId: string;
  paused: boolean;
  createdAt: Date;
  company: { id: number; name: string };
  // Jobs of this source still on the board (closed ones not counted)
  openJobs: number;
  // Open jobs first seen in the last 7 days
  newJobs: number;
  // All its jobs, closed included, and those I marked (status or note):
  // deleting the source keeps markedJobs and removes the rest
  totalJobs: number;
  markedJobs: number;
  // Days with a failed sync since its last successful one: the Sources
  // page suggests the company moved after 3. 0 while it works.
  failingDays: number;
  // The newest sync attempt, null before the first one
  lastRun: {
    id: number;
    status: 'running' | 'succeeded' | 'failed';
    startedAt: Date;
    finishedAt: Date | null;
    newCount: number;
    updatedCount: number;
    unchangedCount: number;
    closedCount: number;
    error: string | null;
  } | null;
};

// Postgres error code for a unique constraint violation
const UNIQUE_VIOLATION = '23505';

// The same board was added in the meantime (two tabs, a double click)
export class DuplicateSourceError extends Error {}

// The only place that writes SQL for sources: the service stays testable
// with a plain mock, and queries are in one file
@Injectable()
export class SourcesRepository {
  // Days for failingDays are counted in the radar's zone, where 07:00 is
  private readonly timeZone: string;

  constructor(
    @Inject(DRIZZLE) private readonly db: Db,
    // Optional so tests can build it with the database alone
    @Optional() config?: ConfigService<Env, true>,
  ) {
    this.timeZone = config?.get('INGEST_TZ', { infer: true }) ?? 'UTC';
  }

  async findIdByBoard({
    provider,
    boardId,
  }: BoardLink): Promise<number | null> {
    const [row] = await this.db
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.provider, provider), eq(sources.boardId, boardId)))
      .limit(1);
    return row?.id ?? null;
  }

  async list(): Promise<SourceView[]> {
    return this.selectView().orderBy(asc(companies.name), asc(sources.id));
  }

  async findById(id: number): Promise<SourceView | null> {
    const [row] = await this.selectView().where(eq(sources.id, id));
    return row ?? null;
  }

  // Company and source in one transaction: a source never points at a
  // company that failed to save, and a failed source leaves no new company
  async create(board: BoardLink, companyName: string): Promise<number> {
    try {
      return await this.db.transaction(async (tx) => {
        // The company may already exist (a second board of the same company).
        // DO UPDATE instead of DO NOTHING so RETURNING always gives the id.
        const [company] = await tx
          .insert(companies)
          .values({ name: companyName })
          .onConflictDoUpdate({
            target: companies.name,
            set: { name: companyName },
          })
          .returning({ id: companies.id });

        const [source] = await tx
          .insert(sources)
          .values({ companyId: company.id, ...board })
          .returning({ id: sources.id });
        return source.id;
      });
    } catch (err) {
      // Drizzle wraps the driver error; the Postgres code is on its cause
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === UNIQUE_VIOLATION) throw new DuplicateSourceError();
      throw err;
    }
  }

  // Returns false when there is no such source
  async setPaused(id: number, paused: boolean): Promise<boolean> {
    const rows = await this.db
      .update(sources)
      .set({ paused })
      .where(eq(sources.id, id))
      .returning({ id: sources.id });
    return rows.length > 0;
  }

  // Deletes a source with its runs and the jobs I never touched. Jobs with
  // an application row (a status or a note) stay, closed and with no source.
  // Returns null when there is no such source.
  async delete(
    id: number,
  ): Promise<{ deletedJobs: number; keptJobs: number } | null> {
    return this.db.transaction(async (tx) => {
      // FOR UPDATE waits for a sync of this source to commit (its inserts
      // hold a key-share lock on the row), so jobs it just added are seen
      const [source] = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(eq(sources.id, id))
        .for('update');
      if (!source) return null;

      const touched = tx
        .select({ one: sql`1` })
        .from(applications)
        .where(eq(applications.jobId, jobs.id));
      const deleted = await tx
        .delete(jobs)
        .where(and(eq(jobs.sourceId, id), notExists(touched)))
        .returning({ id: jobs.id });

      // What's left is mine: keep it, labelled closed (a date already set stays)
      const kept = await tx
        .update(jobs)
        .set({ closedAt: sql`coalesce(${jobs.closedAt}, now())` })
        .where(eq(jobs.sourceId, id))
        .returning({ id: jobs.id });

      // Runs go with it (cascade); the kept jobs get source_id NULL (set null)
      await tx.delete(sources).where(eq(sources.id, id));
      return { deletedJobs: deleted.length, keptJobs: kept.length };
    });
  }

  private selectView() {
    // The newest run of each source: DISTINCT ON keeps the first row per
    // source_id in the ORDER BY, and the (source_id, started_at) index serves it
    const lastRun = this.db
      .selectDistinctOn([ingestRuns.sourceId])
      .from(ingestRuns)
      .orderBy(ingestRuns.sourceId, desc(ingestRuns.startedAt))
      .as('last_run');

    return this.db
      .select({
        id: sources.id,
        provider: sources.provider,
        boardId: sources.boardId,
        paused: sources.paused,
        createdAt: sources.createdAt,
        company: { id: companies.id, name: companies.name },
        // Jobs still on the board. A subquery per source row; the unique
        // (source_id, external_id) index serves the lookup by source_id.
        openJobs: sql<number>`(
          select count(*)::int from ${jobs}
          where ${jobs.sourceId} = ${sources.id} and ${jobs.closedAt} is null
        )`.mapWith(Number),
        // Open jobs that first appeared in the last 7 days
        newJobs: sql<number>`(
          select count(*)::int from ${jobs}
          where ${jobs.sourceId} = ${sources.id} and ${jobs.closedAt} is null
            and ${jobs.firstSeenAt} >= now() - interval '7 days'
        )`.mapWith(Number),
        // For the delete confirmation: delete() removes every job of the
        // source except the marked ones (those with an application row)
        totalJobs: sql<number>`(
          select count(*)::int from ${jobs} where ${jobs.sourceId} = ${sources.id}
        )`.mapWith(Number),
        markedJobs: sql<number>`(
          select count(*)::int from ${jobs}
          join ${applications} on ${applications.jobId} = ${jobs.id}
          where ${jobs.sourceId} = ${sources.id}
        )`.mapWith(Number),
        // Distinct days with a failed run after the last successful one. A
        // source that never succeeded counts all its failed days.
        failingDays: sql<number>`(
          select count(distinct (f.started_at at time zone ${this.timeZone})::date)::int
          from ${ingestRuns} f
          where f.source_id = ${sources.id} and f.status = 'failed'
            and f.started_at > coalesce((
              select max(ok.started_at) from ${ingestRuns} ok
              where ok.source_id = ${sources.id} and ok.status = 'succeeded'
            ), '-infinity')
        )`.mapWith(Number),
        // A LEFT JOIN with no match fills every field with NULL, and Drizzle
        // turns such a nested object into null
        lastRun: {
          id: lastRun.id,
          status: lastRun.status,
          startedAt: lastRun.startedAt,
          finishedAt: lastRun.finishedAt,
          newCount: lastRun.newCount,
          updatedCount: lastRun.updatedCount,
          unchangedCount: lastRun.unchangedCount,
          closedCount: lastRun.closedCount,
          error: lastRun.error,
        },
      })
      .from(sources)
      .innerJoin(companies, eq(companies.id, sources.companyId))
      .leftJoin(lastRun, eq(lastRun.sourceId, sources.id))
      .$dynamic();
  }
}
