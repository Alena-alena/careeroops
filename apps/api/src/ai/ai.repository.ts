import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { jobExtractions, jobs, llmCalls } from '../db/schema.js';
import type { JobExtraction } from './extraction.js';

export type LlmCallRow = typeof llmCalls.$inferInsert;

// The job id as long as the job is there: one deleted during the call is
// logged without it (a plain id would break the foreign key) and its cost
// still counts
export const withJob = (call: LlmCallRow) => ({
  ...call,
  jobId:
    call.jobId == null
      ? null
      : sql<number>`(select ${jobs.id} from ${jobs} where ${jobs.id} = ${call.jobId})`,
});

@Injectable()
export class AiRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // What this calendar month's calls cost, in US dollars. The month is UTC,
  // as providers bill it
  async spentThisMonth(): Promise<number> {
    const [row] = await this.db
      .select({
        total: sql<string>`coalesce(sum(${llmCalls.costUsd}), 0)`,
      })
      .from(llmCalls)
      .where(
        sql`${llmCalls.createdAt} >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`,
      );
    return Number(row?.total ?? 0);
  }

  // The mean cost of a task's calls that answered, in US dollars; null
  // before its first
  async averageCost(task: string): Promise<number | null> {
    const [row] = await this.db
      .select({ avg: sql<string | null>`avg(${llmCalls.costUsd})` })
      .from(llmCalls)
      .where(sql`${llmCalls.task} = ${task} and ${llmCalls.status} = 'ok'`);
    return row?.avg == null ? null : Number(row.avg);
  }

  async logCall(call: LlmCallRow): Promise<number> {
    const [row] = await this.db
      .insert(llmCalls)
      .values(withJob(call))
      .returning({ id: llmCalls.id });
    return row!.id;
  }

  // The call and its extraction together: a stored extraction always has
  // its cost logged. Only a reading of the job's current content is stored
  // (the insert reads the job back with its hash): a job deleted or changed
  // during the call gets no row, so an older reading finishing late never
  // replaces a newer one. The call is logged all the same.
  async saveExtraction(
    call: LlmCallRow,
    extraction: {
      jobId: number;
      contentHash: string;
      model: string;
      promptVersion: string;
      data: JobExtraction;
    },
  ): Promise<number> {
    return this.db.transaction(async (tx) => {
      const [logged] = await tx
        .insert(llmCalls)
        .values(withJob(call))
        .returning({ id: llmCalls.id });
      const callId = logged!.id;
      await tx
        .insert(jobExtractions)
        .select(
          sql`select jobs.id, ${extraction.contentHash}, ${extraction.model}, ${extraction.promptVersion}, ${JSON.stringify(extraction.data)}::jsonb, ${callId}::int, now()
              from jobs where jobs.id = ${extraction.jobId} and jobs.content_hash = ${extraction.contentHash}`,
        )
        .onConflictDoUpdate({
          target: jobExtractions.jobId,
          set: {
            contentHash: sql`excluded.content_hash`,
            model: sql`excluded.model`,
            promptVersion: sql`excluded.prompt_version`,
            data: sql`excluded.data`,
            llmCallId: sql`excluded.llm_call_id`,
            extractedAt: sql`excluded.extracted_at`,
          },
        });
      return callId;
    });
  }
}
