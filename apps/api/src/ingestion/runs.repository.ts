import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { ingestRuns } from '../db/schema.js';
import type { RunCounts } from './jobs.repository.js';

// Postgres error code for a unique constraint violation
const UNIQUE_VIOLATION = '23505';

// A sync of this source is already running (the partial unique index
// ingest_runs_one_running_per_source refused a second one)
export class SyncInProgressError extends Error {}

export type RunView = {
  id: number;
  sourceId: number;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: Date;
  finishedAt: Date | null;
  newCount: number;
  updatedCount: number;
  unchangedCount: number;
  closedCount: number;
  error: string | null;
};

@Injectable()
export class RunsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async start(sourceId: number): Promise<RunView> {
    try {
      const [run] = await this.db
        .insert(ingestRuns)
        .values({ sourceId })
        .returning();
      return run;
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === UNIQUE_VIOLATION) throw new SyncInProgressError();
      throw err;
    }
  }

  // null when the run is gone: its source was deleted meanwhile (cascade)
  async succeed(id: number, counts: RunCounts): Promise<RunView | null> {
    return this.finish(id, {
      status: 'succeeded',
      newCount: counts.new,
      updatedCount: counts.updated,
      unchangedCount: counts.unchanged,
      closedCount: counts.closed,
    });
  }

  async fail(id: number, error: string): Promise<RunView | null> {
    return this.finish(id, { status: 'failed', error });
  }

  // Runs left "running" by a process that stopped mid-sync. Nothing will
  // finish them, and the unique index would block the next sync forever.
  async failInterrupted(): Promise<number> {
    const rows = await this.db
      .update(ingestRuns)
      .set({
        status: 'failed',
        finishedAt: new Date(),
        error: 'Interrupted: the API stopped during the sync',
      })
      .where(eq(ingestRuns.status, 'running'))
      .returning({ id: ingestRuns.id });
    return rows.length;
  }

  private async finish(
    id: number,
    values: Partial<typeof ingestRuns.$inferInsert>,
  ): Promise<RunView | null> {
    const [run] = await this.db
      .update(ingestRuns)
      .set({ ...values, finishedAt: new Date() })
      .where(eq(ingestRuns.id, id))
      .returning();
    return run ?? null;
  }
}
