import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { importBatches, importBatchItems } from '../db/schema.js';
import type { BatchItem } from './sources.service.js';

// A line's result as stored: the check's answer without the link, which
// has its own column
export type StoredResult = DistributiveOmit<BatchItem, 'link'>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export type ImportBatchView = typeof importBatches.$inferSelect;

// Postgres error code for a unique constraint violation
const UNIQUE_VIOLATION = '23505';

// A list is already being checked (the partial unique index on status)
export class ImportBusyError extends Error {}

// Rows inserted per statement: 4 parameters each, far below Postgres' limit
const CHUNK = 500;

@Injectable()
export class ImportBatchesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // A new list replaces the finished one; while one runs, ImportBusyError
  async create(links: string[]): Promise<ImportBatchView> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx.delete(importBatches).where(eq(importBatches.status, 'done'));
        const [batch] = await tx
          .insert(importBatches)
          .values({ total: links.length })
          .returning();
        for (let i = 0; i < links.length; i += CHUNK) {
          await tx
            .insert(importBatchItems)
            .values(
              links
                .slice(i, i + CHUNK)
                .map((link, j) => ({ batchId: batch.id, idx: i + j, link })),
            );
        }
        return batch;
      });
    } catch (err) {
      // Drizzle wraps the driver error; the Postgres code is on its cause
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === UNIQUE_VIOLATION) throw new ImportBusyError();
      throw err;
    }
  }

  // Lists left running by a stopped process: resumed at startup
  async running(): Promise<ImportBatchView[]> {
    return this.db
      .select()
      .from(importBatches)
      .where(eq(importBatches.status, 'running'));
  }

  async links(batchId: number): Promise<string[]> {
    const rows = await this.db
      .select({ link: importBatchItems.link })
      .from(importBatchItems)
      .where(eq(importBatchItems.batchId, batchId))
      .orderBy(asc(importBatchItems.idx));
    return rows.map((r) => r.link);
  }

  // Lines with no result yet: all of them on a new list, the rest on resume
  async pending(batchId: number): Promise<{ idx: number; link: string }[]> {
    return this.db
      .select({ idx: importBatchItems.idx, link: importBatchItems.link })
      .from(importBatchItems)
      .where(
        and(
          eq(importBatchItems.batchId, batchId),
          isNull(importBatchItems.result),
        ),
      )
      .orderBy(asc(importBatchItems.idx));
  }

  // One line's result, and the progress with it. Only a line without a
  // result counts, so a line saved twice (a resume racing) counts once.
  async saveResult(
    batchId: number,
    idx: number,
    result: StoredResult,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const saved = await tx
        .update(importBatchItems)
        .set({ result })
        .where(
          and(
            eq(importBatchItems.batchId, batchId),
            eq(importBatchItems.idx, idx),
            isNull(importBatchItems.result),
          ),
        )
        .returning({ idx: importBatchItems.idx });
      if (saved.length === 0) return;
      await tx
        .update(importBatches)
        .set({ done: sql`${importBatches.done} + 1` })
        .where(eq(importBatches.id, batchId));
    });
  }

  async finish(batchId: number): Promise<void> {
    await this.db
      .update(importBatches)
      .set({ status: 'done', finishedAt: sql`now()` })
      .where(eq(importBatches.id, batchId));
  }

  // The newest list with its results so far: the links (the page puts the
  // list back in its box after a reload), counts per status while it runs,
  // every line's result once it is done
  async latest(): Promise<{
    batch: ImportBatchView;
    links: string[];
    counts: Record<string, number>;
    items: BatchItem[] | null;
  } | null> {
    const [batch] = await this.db
      .select()
      .from(importBatches)
      .orderBy(desc(importBatches.id))
      .limit(1);
    if (!batch) return null;

    const status = sql<string>`${importBatchItems.result}->>'status'`;
    const counted = await this.db
      .select({ status, count: sql<number>`count(*)::int` })
      .from(importBatchItems)
      .where(
        and(
          eq(importBatchItems.batchId, batch.id),
          sql`${importBatchItems.result} is not null`,
        ),
      )
      .groupBy(status);
    const counts = Object.fromEntries(counted.map((c) => [c.status, c.count]));

    if (batch.status !== 'done') {
      return { batch, links: await this.links(batch.id), counts, items: null };
    }
    const rows = await this.db
      .select({ link: importBatchItems.link, result: importBatchItems.result })
      .from(importBatchItems)
      .where(eq(importBatchItems.batchId, batch.id))
      .orderBy(asc(importBatchItems.idx));
    const items = rows.map(
      (r) => ({ link: r.link, ...(r.result as StoredResult) }) as BatchItem,
    );
    return { batch, links: items.map((i) => i.link), counts, items };
  }

  // A finished list, closed by the person; false if there is no such
  // finished list (none, or still running)
  async remove(id: number): Promise<boolean> {
    const rows = await this.db
      .delete(importBatches)
      .where(and(eq(importBatches.id, id), eq(importBatches.status, 'done')))
      .returning({ id: importBatches.id });
    return rows.length > 0;
  }
}
