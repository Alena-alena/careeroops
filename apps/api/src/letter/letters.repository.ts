import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { withJob, type LlmCallRow } from '../ai/ai.repository.js';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { jobs, letters, llmCalls, profile } from '../db/schema.js';
import type { LetterContent } from './letter-content.js';

// One version in a job's list: who made it and from what, with its text
// (two short texts: no need to load them one by one, as resumes are)
export type Letter = {
  id: number;
  jobId: number;
  version: number;
  source: 'ai' | 'edit';
  basedOnId: number | null;
  profileVersion: number;
  // My profile changed since: the facts it was made from may differ now
  stale: boolean;
  model: string | null;
  promptVersion: string | null;
  createdAt: Date;
  content: LetterContent;
};

const columns = {
  id: letters.id,
  jobId: letters.jobId,
  version: letters.version,
  source: letters.source,
  basedOnId: letters.basedOnId,
  profileVersion: letters.profileVersion,
  model: letters.model,
  promptVersion: letters.promptVersion,
  createdAt: letters.createdAt,
  content: letters.content,
  stale: sql<boolean>`${letters.profileVersion} <> coalesce((select ${profile.fitVersion} from ${profile} where ${profile.id} = 1), 0)`,
};

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// The next version of a job's letter, the job's row locked first so two
// saves at once number one after the other (as resumes are). Null when the
// job is gone
async function insertVersion(
  tx: Tx,
  values: Omit<typeof letters.$inferInsert, 'version'>,
): Promise<number | null> {
  const [job] = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.id, values.jobId))
    .for('update');
  if (!job) return null;
  const [row] = await tx
    .insert(letters)
    .values({
      ...values,
      version: sql<number>`(select coalesce(max(${letters.version}), 0) + 1 from ${letters} where ${letters.jobId} = ${values.jobId})`,
    })
    .returning({ id: letters.id });
  return row!.id;
}

@Injectable()
export class LettersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // A job's versions, newest first
  list(jobId: number): Promise<Letter[]> {
    return this.db
      .select(columns)
      .from(letters)
      .where(eq(letters.jobId, jobId))
      .orderBy(desc(letters.version));
  }

  async get(id: number): Promise<Letter | null> {
    const [row] = await this.db
      .select(columns)
      .from(letters)
      .where(eq(letters.id, id));
    return row ?? null;
  }

  // The model's letter and its call together: a stored letter always has
  // its cost logged. The call is logged even when the job went meanwhile
  async saveWritten(
    call: LlmCallRow,
    jobId: number,
    profileVersion: number,
    content: LetterContent,
  ): Promise<Letter | null> {
    const id = await this.db.transaction(async (tx) => {
      const [logged] = await tx
        .insert(llmCalls)
        .values(withJob(call))
        .returning({ id: llmCalls.id });
      return insertVersion(tx, {
        jobId,
        source: 'ai',
        content,
        profileVersion,
        model: call.model ?? null,
        promptVersion: call.promptVersion ?? null,
        llmCallId: logged!.id,
      });
    });
    return id === null ? null : this.get(id);
  }

  // My edit of a version: the next version, pointing at the one it started
  // from. Null when the job is gone
  async saveEdit(
    jobId: number,
    basedOnId: number,
    profileVersion: number,
    content: LetterContent,
  ): Promise<Letter | null> {
    const id = await this.db.transaction((tx) =>
      insertVersion(tx, {
        jobId,
        source: 'edit',
        content,
        profileVersion,
        basedOnId,
      }),
    );
    return id === null ? null : this.get(id);
  }
}
