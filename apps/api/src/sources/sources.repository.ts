import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { companies, ingestRuns, sources } from '../db/schema.js';
import type { BoardLink } from './board-link.js';

// What the API returns for a source: the board plus its company's name
export type SourceView = {
  id: number;
  provider: BoardLink['provider'];
  boardId: string;
  paused: boolean;
  createdAt: Date;
  company: { id: number; name: string };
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
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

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

  // Returns false when there is no such source. Its runs go with it (cascade)
  // and its jobs stay with no source (set null); task 9 decides which of
  // those jobs to delete.
  async delete(id: number): Promise<boolean> {
    const rows = await this.db
      .delete(sources)
      .where(eq(sources.id, id))
      .returning({ id: sources.id });
    return rows.length > 0;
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
