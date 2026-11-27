import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { radarRuns } from '../db/schema.js';

export type RadarRunView = typeof radarRuns.$inferSelect;
export type RadarTrigger = RadarRunView['trigger'];

export type RadarSummary = {
  status: 'succeeded' | 'partial' | 'failed';
  sourcesTotal: number;
  sourcesFailed: number;
  newCount: number;
  closedCount: number;
};

@Injectable()
export class RadarRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async start(trigger: RadarTrigger): Promise<RadarRunView> {
    const [run] = await this.db
      .insert(radarRuns)
      .values({ trigger })
      .returning();
    return run;
  }

  async finish(id: number, summary: RadarSummary): Promise<void> {
    await this.db
      .update(radarRuns)
      .set({ ...summary, finishedAt: new Date() })
      .where(eq(radarRuns.id, id));
  }

  async latest(): Promise<RadarRunView | null> {
    const [run] = await this.db
      .select()
      .from(radarRuns)
      .orderBy(desc(radarRuns.startedAt), desc(radarRuns.id))
      .limit(1);
    return run ?? null;
  }

  // When the last run that got through started. A partial run counts: the
  // sources that failed show their own errors, and running everything again
  // at every startup wouldn't fix them.
  async lastCompletedStart(): Promise<Date | null> {
    const [run] = await this.db
      .select({ startedAt: radarRuns.startedAt })
      .from(radarRuns)
      .where(inArray(radarRuns.status, ['succeeded', 'partial']))
      .orderBy(desc(radarRuns.startedAt))
      .limit(1);
    return run?.startedAt ?? null;
  }

  // A run still marked running at startup belongs to a process that died
  async failInterrupted(): Promise<number> {
    const rows = await this.db
      .update(radarRuns)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(eq(radarRuns.status, 'running'))
      .returning({ id: radarRuns.id });
    return rows.length;
  }
}
