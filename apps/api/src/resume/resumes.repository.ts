import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { withJob, type LlmCallRow } from '../ai/ai.repository.js';
import { DRIZZLE, type Db } from '../db/db.module.js';
import {
  jobs,
  llmCalls,
  profile,
  resumeEmails,
  resumes,
} from '../db/schema.js';
import type { ResumeContent } from './resume-content.js';

// One version in a job's list: who made it and from what, without the text
export type ResumeVersion = {
  id: number;
  version: number;
  source: 'ai' | 'edit';
  basedOnId: number | null;
  profileVersion: number;
  // My profile changed since: the facts it was made from may differ now
  stale: boolean;
  model: string | null;
  promptVersion: string | null;
  createdAt: Date;
};

export type Resume = ResumeVersion & { jobId: number; content: ResumeContent };

const columns = {
  id: resumes.id,
  jobId: resumes.jobId,
  version: resumes.version,
  source: resumes.source,
  basedOnId: resumes.basedOnId,
  profileVersion: resumes.profileVersion,
  model: resumes.model,
  promptVersion: resumes.promptVersion,
  createdAt: resumes.createdAt,
  // No profile row yet is version 0, as FitRepository.profile() reads it
  stale: sql<boolean>`${resumes.profileVersion} <> coalesce((select ${profile.fitVersion} from ${profile} where ${profile.id} = 1), 0)`,
};

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// The next version of a job's resume. The job's row is locked first, so a
// tailoring and an edit saved at once number their versions one after the
// other instead of both taking the same one. Null when the job is gone.
async function insertVersion(
  tx: Tx,
  values: Omit<typeof resumes.$inferInsert, 'version'>,
): Promise<number | null> {
  const [job] = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.id, values.jobId))
    .for('update');
  if (!job) return null;
  const [row] = await tx
    .insert(resumes)
    .values({
      ...values,
      version: sql<number>`(select coalesce(max(${resumes.version}), 0) + 1 from ${resumes} where ${resumes.jobId} = ${values.jobId})`,
    })
    .returning({ id: resumes.id });
  return row!.id;
}

@Injectable()
export class ResumesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // A job's versions, newest first
  async list(jobId: number): Promise<ResumeVersion[]> {
    const rows = await this.db
      .select(columns)
      .from(resumes)
      .where(eq(resumes.jobId, jobId))
      .orderBy(desc(resumes.version));
    return rows.map(({ jobId: _jobId, ...r }) => r);
  }

  async get(id: number): Promise<Resume | null> {
    const [row] = await this.db
      .select({ ...columns, content: resumes.content })
      .from(resumes)
      .where(eq(resumes.id, id));
    return row ?? null;
  }

  // The model's resume and its call together, as fit assessments are
  // stored: a stored resume always has its cost logged. The call is logged
  // even when the job went during the call (null then)
  async saveTailored(
    call: LlmCallRow,
    jobId: number,
    profileVersion: number,
    content: ResumeContent,
  ): Promise<Resume | null> {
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
    content: ResumeContent,
  ): Promise<Resume | null> {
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

  // The email and the name this job's resumes show, when I picked them;
  // null for my default
  async pick(
    jobId: number,
  ): Promise<{ email: string | null; fullName: string | null }> {
    const [row] = await this.db
      .select({ email: resumeEmails.email, fullName: resumeEmails.fullName })
      .from(resumeEmails)
      .where(eq(resumeEmails.jobId, jobId));
    return { email: row?.email ?? null, fullName: row?.fullName ?? null };
  }

  // Picks the email and/or the name for this job's resumes; null goes back
  // to my default, a field left out stays as it is. False when the job is
  // gone
  async setPick(
    jobId: number,
    patch: { email?: string | null; fullName?: string | null },
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [job] = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(eq(jobs.id, jobId))
        .for('update');
      if (!job) return false;
      const [row] = await tx
        .select({ email: resumeEmails.email, fullName: resumeEmails.fullName })
        .from(resumeEmails)
        .where(eq(resumeEmails.jobId, jobId));
      const next = {
        email: patch.email === undefined ? (row?.email ?? null) : patch.email,
        fullName:
          patch.fullName === undefined
            ? (row?.fullName ?? null)
            : patch.fullName,
      };
      if (next.email === null && next.fullName === null) {
        await tx.delete(resumeEmails).where(eq(resumeEmails.jobId, jobId));
        return true;
      }
      await tx
        .insert(resumeEmails)
        .values({ jobId, ...next })
        .onConflictDoUpdate({
          target: resumeEmails.jobId,
          set: { ...next, updatedAt: sql`now()` },
        });
      return true;
    });
  }
}
