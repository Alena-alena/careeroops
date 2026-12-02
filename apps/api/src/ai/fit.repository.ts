import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { llmCalls } from '../db/schema.js';
import type { LlmCallRow } from './ai.repository.js';
import type {
  FitAssessment,
  FitVerdict,
  JobExtraction,
  Requirement,
} from './extraction.js';
import { withJob } from './ai.repository.js';

// A failed assessment counts against the job like a failed reading does
// (extractions.repository.ts): after this many on its current content, the
// automatic run leaves it alone; the button can still try
export const MAX_FIT_FAILURES = 2;

// What an assessment is judged from: the job as the model read it
export type JobToAssess = {
  id: number;
  title: string;
  company: string | null;
  contentHash: string;
  extraction: JobExtraction;
};

// My confirmed profile, as the model sees it
export type ProfileForFit = {
  version: number;
  facts: {
    id: number;
    kind: string;
    text: string;
    about: string;
    skills: string[];
  }[];
  skills: { name: string; level: string }[];
  targetRoles: { title: string; level: string | null }[];
};

export type StoredAssessment = {
  id: number;
  verdict: FitVerdict;
  summary: string;
  coverage: number | null;
  requirements: Requirement[];
  model: string;
  promptVersion: string;
  profileVersion: number;
  contentHash: string;
  createdAt: Date;
  // What I said about it, if anything
  feedback: Feedback | null;
};

export type Feedback = {
  agree: boolean;
  // Null when I agree
  myVerdict: FitVerdict | null;
  comment: string | null;
  updatedAt: Date;
};

// The latest assessment of a job, whether it still fits what it was judged
// from, and a failed try since, if any
export type AssessmentState = {
  latest: StoredAssessment | null;
  // Changed since the latest assessment: my profile, the job, or both
  staleBecause: ('profile' | 'job')[];
  // The error code of a failed call after the latest assessment
  failed: string | null;
  // The job has been read by the model, so it can be assessed
  extracted: boolean;
};

const JOB_COLUMNS = sql`j.id, j.title, c.name as company, j.content_hash, e.data as extraction`;

type JobRow = {
  id: number;
  title: string;
  company: string | null;
  content_hash: string;
  extraction: JobExtraction;
};

const toJob = (r: JobRow): JobToAssess => ({
  id: r.id,
  title: r.title,
  company: r.company,
  contentHash: r.content_hash,
  extraction: r.extraction,
});

@Injectable()
export class FitRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // New jobs worth assessing, newest first:
  // - read by the model for their current content
  // - past the rules of the fit (location and role): filtered_by is null
  // - open, not an aggregator's copy, first seen in the last `maxAgeDays`
  //   (as the reading: an old posting found now is assessed too)
  // - never assessed on this content (a profile change makes an assessment
  //   stale, but re-running it is my choice: the button)
  // - fewer than MAX_FIT_FAILURES failed assessments on this content
  async pending(limit: number, maxAgeDays: number): Promise<JobToAssess[]> {
    const { rows } = await this.db.execute<JobRow>(sql`
      select ${JOB_COLUMNS}
      from jobs j
      join job_extractions e on e.job_id = j.id and e.content_hash = j.content_hash
      join job_matches m
        on m.job_id = j.id
        and m.content_hash = j.content_hash
        and m.filtered_by is null
      left join companies c on c.id = j.company_id
      where j.closed_at is null
        and j.duplicate_of_id is null
        and j.first_seen_at >= now() - make_interval(days => ${maxAgeDays})
        and not exists (
          select 1 from fit_assessments f
          where f.job_id = j.id and f.content_hash = j.content_hash
        )
        and (
          select count(*) from llm_calls l
          where l.job_id = j.id
            and l.task = 'assess_fit'
            and l.status <> 'ok'
            and l.created_at >= coalesce(j.content_changed_at, j.first_seen_at)
        ) < ${MAX_FIT_FAILURES}
      order by coalesce(j.posted_at, j.first_seen_at) desc, j.id desc
      limit ${limit}
    `);
    return rows.map(toJob);
  }

  // The posting's text as published, for a cover letter; null when the
  // job is gone or its board gave none
  async posting(id: number): Promise<string | null> {
    const { rows } = await this.db.execute<{ text: string | null }>(
      sql`select description_text as text from jobs where id = ${id}`,
    );
    return rows[0]?.text ?? null;
  }

  // One job to assess by hand: 'missing' when there is no such job,
  // 'not_extracted' when the model hasn't read its current content
  async job(id: number): Promise<JobToAssess | 'missing' | 'not_extracted'> {
    const { rows } = await this.db.execute<
      Omit<JobRow, 'extraction'> & { extraction: JobExtraction | null }
    >(sql`
      select ${JOB_COLUMNS}
      from jobs j
      left join job_extractions e on e.job_id = j.id and e.content_hash = j.content_hash
      left join companies c on c.id = j.company_id
      where j.id = ${id}
    `);
    const row = rows[0];
    if (!row) return 'missing';
    if (!row.extraction) return 'not_extracted';
    return toJob({ ...row, extraction: row.extraction });
  }

  // The facts, skills and target roles the profile holds now, with its
  // version, read in one statement so they agree with each other
  async profile(): Promise<ProfileForFit> {
    const { rows } = await this.db.execute<{
      version: number | null;
      facts: ProfileForFit['facts'] | null;
      skills: ProfileForFit['skills'] | null;
      roles: ProfileForFit['targetRoles'] | null;
    }>(sql`
      select
        (select fit_version from profile where id = 1) as version,
        (select json_agg(json_build_object('id', id, 'kind', kind, 'text', text, 'about', about, 'skills', skills) order by position, id)
           from profile_facts) as facts,
        (select json_agg(json_build_object('name', name, 'level', level) order by name)
           from profile_skills) as skills,
        (select json_agg(json_build_object('title', title, 'level', nullif(level, '')) order by position, id)
           from target_roles) as roles
    `);
    const row = rows[0];
    return {
      version: row?.version ?? 0,
      facts: row?.facts ?? [],
      skills: row?.skills ?? [],
      targetRoles: row?.roles ?? [],
    };
  }

  // The call and its assessment together, like saveExtraction: a stored
  // assessment always has its cost logged. Stored only while the job still
  // has the content it was judged on; the call is logged either way.
  // Answers the assessment's id, or null when the job changed or went.
  async save(
    call: LlmCallRow,
    job: { id: number; contentHash: string },
    profileVersion: number,
    result: {
      assessment: FitAssessment;
      coverage: number | null;
      model: string;
      promptVersion: string;
    },
  ): Promise<number | null> {
    return this.db.transaction(async (tx) => {
      const [logged] = await tx
        .insert(llmCalls)
        .values(withJob(call))
        .returning({ id: llmCalls.id });
      const { rows } = await tx.execute<{ id: number }>(sql`
        insert into fit_assessments
          (job_id, profile_version, content_hash, verdict, summary, coverage,
           requirements, model, prompt_version, llm_call_id)
        select jobs.id, ${profileVersion}::int, ${job.contentHash},
          ${result.assessment.verdict}::fit_verdict, ${result.assessment.summary},
          ${result.coverage}::numeric, ${JSON.stringify(result.assessment.requirements)}::jsonb,
          ${result.model}, ${result.promptVersion}, ${logged!.id}::int
        from jobs where jobs.id = ${job.id} and jobs.content_hash = ${job.contentHash}
        returning id
      `);
      return rows[0]?.id ?? null;
    });
  }

  // Where a job's assessment stands, for its page
  async state(jobId: number): Promise<AssessmentState> {
    const { rows } = await this.db.execute<{
      extracted: boolean;
      job_hash: string | null;
      profile_version: number | null;
      latest: {
        id: number;
        verdict: FitVerdict;
        summary: string;
        coverage: string | number | null;
        requirements: Requirement[];
        model: string;
        prompt_version: string;
        profile_version: number;
        content_hash: string;
        created_at: string;
      } | null;
      failed: string | null;
      feedback: {
        agree: boolean;
        my_verdict: FitVerdict | null;
        comment: string | null;
        updated_at: string;
      } | null;
    }>(sql`
      with latest as (
        select * from fit_assessments where job_id = ${jobId}
        order by created_at desc, id desc limit 1
      )
      select
        exists (
          select 1 from job_extractions e join jobs j on j.id = e.job_id
          where e.job_id = ${jobId} and e.content_hash = j.content_hash
        ) as extracted,
        (select content_hash from jobs where id = ${jobId}) as job_hash,
        (select fit_version from profile where id = 1) as profile_version,
        (select row_to_json(latest) from latest) as latest,
        (select row_to_json(fb) from fit_feedback fb
          where fb.assessment_id = (select id from latest)) as feedback,
        (select split_part(l.error, ':', 1) from llm_calls l
          where l.job_id = ${jobId} and l.task = 'assess_fit' and l.status <> 'ok'
            and l.created_at > coalesce((select created_at from latest), '-infinity')
          order by l.created_at desc limit 1) as failed
    `);
    const row = rows[0];
    const l = row?.latest ?? null;
    const latest: StoredAssessment | null = l && {
      id: l.id,
      verdict: l.verdict,
      summary: l.summary,
      coverage: l.coverage == null ? null : Number(l.coverage),
      requirements: l.requirements,
      model: l.model,
      promptVersion: l.prompt_version,
      profileVersion: l.profile_version,
      contentHash: l.content_hash,
      createdAt: new Date(l.created_at),
      feedback: row?.feedback
        ? {
            agree: row.feedback.agree,
            myVerdict: row.feedback.my_verdict,
            comment: row.feedback.comment,
            updatedAt: new Date(row.feedback.updated_at),
          }
        : null,
    };
    const staleBecause: AssessmentState['staleBecause'] = [];
    if (latest && latest.profileVersion !== (row?.profile_version ?? 0)) {
      staleBecause.push('profile');
    }
    if (latest && row?.job_hash && latest.contentHash !== row.job_hash) {
      staleBecause.push('job');
    }
    return {
      latest,
      staleBecause,
      failed: row?.failed ?? null,
      extracted: row?.extracted ?? false,
    };
  }

  // The verdict of an assessment, or null when there is no such one
  async verdictOf(assessmentId: number): Promise<FitVerdict | null> {
    const { rows } = await this.db.execute<{ verdict: FitVerdict }>(
      sql`select verdict from fit_assessments where id = ${assessmentId}`,
    );
    return rows[0]?.verdict ?? null;
  }

  // My feedback on an assessment, replacing what I said before
  async saveFeedback(
    assessmentId: number,
    input: {
      agree: boolean;
      myVerdict: FitVerdict | null;
      comment: string | null;
    },
  ): Promise<Feedback> {
    const { rows } = await this.db.execute<{
      agree: boolean;
      my_verdict: FitVerdict | null;
      comment: string | null;
      updated_at: string;
    }>(sql`
      insert into fit_feedback (assessment_id, agree, my_verdict, comment)
      values (${assessmentId}, ${input.agree}, ${input.myVerdict}::fit_verdict, ${input.comment})
      on conflict (assessment_id) do update set
        agree = excluded.agree,
        my_verdict = excluded.my_verdict,
        comment = excluded.comment,
        updated_at = now()
      returning agree, my_verdict, comment, updated_at::text
    `);
    const r = rows[0]!;
    return {
      agree: r.agree,
      myVerdict: r.my_verdict,
      comment: r.comment,
      updatedAt: new Date(r.updated_at),
    };
  }

  // Take my feedback back; false when there was none
  async deleteFeedback(assessmentId: number): Promise<boolean> {
    const { rowCount } = await this.db.execute(
      sql`delete from fit_feedback where assessment_id = ${assessmentId}`,
    );
    return (rowCount ?? 0) > 0;
  }
}
