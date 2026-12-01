import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import type { FitVerdict } from '../ai/extraction.js';

export type Disagreement = {
  assessmentId: number;
  jobId: number;
  title: string;
  company: string;
  aiVerdict: FitVerdict;
  myVerdict: FitVerdict;
  comment: string | null;
  promptVersion: string;
  at: Date;
};

export type TaskCost = {
  task: string;
  calls: number;
  failed: number;
  costUsd: number;
  monthCostUsd: number;
  // Calls this month: "390 calls · $0.0003 each" says what a cost is made of
  monthCalls: number;
  // Mean cost of a call that answered, all time; null before the first
  avgCostUsd: number | null;
};

const MONTH = sql`date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;

// One day of this month's AI spend, newest first: what each task cost that
// day. The day is UTC, as the month and the provider's bill
export type DayCost = {
  day: string;
  totalUsd: number;
  byTask: { task: string; calls: number; costUsd: number }[];
};

// What the AI quality page counts (M7), straight from the tables the AI
// tasks write: fit_feedback, fit_assessments, llm_calls
@Injectable()
export class StatsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async agreement(): Promise<{ rated: number; agreed: number }> {
    const { rows } = await this.db.execute<{ rated: number; agreed: number }>(
      sql`select count(*)::int as rated, count(*) filter (where agree)::int as agreed from fit_feedback`,
    );
    return rows[0] ?? { rated: 0, agreed: 0 };
  }

  // Disagreements, newest first: what to read before changing the prompt
  async disagreements(limit: number): Promise<Disagreement[]> {
    const { rows } = await this.db.execute<{
      assessment_id: number;
      job_id: number;
      title: string;
      company: string;
      ai_verdict: FitVerdict;
      my_verdict: FitVerdict;
      comment: string | null;
      prompt_version: string;
      at: string;
    }>(sql`
      select fb.assessment_id, j.id as job_id, j.title, c.name as company,
        f.verdict as ai_verdict, fb.my_verdict, fb.comment, f.prompt_version,
        fb.updated_at::text as at
      from fit_feedback fb
      join fit_assessments f on f.id = fb.assessment_id
      join jobs j on j.id = f.job_id
      join companies c on c.id = j.company_id
      where not fb.agree
      order by fb.updated_at desc, fb.assessment_id desc
      limit ${limit}
    `);
    return rows.map((r) => ({
      assessmentId: r.assessment_id,
      jobId: r.job_id,
      title: r.title,
      company: r.company,
      aiVerdict: r.ai_verdict,
      myVerdict: r.my_verdict,
      comment: r.comment,
      promptVersion: r.prompt_version,
      at: new Date(r.at),
    }));
  }

  // The latest verdict of each job assessed, by verdict
  async verdicts(): Promise<Record<FitVerdict, number>> {
    const { rows } = await this.db.execute<{
      verdict: FitVerdict;
      n: number;
    }>(sql`
      select verdict, count(*)::int as n from (
        select distinct on (job_id) verdict from fit_assessments
        order by job_id, created_at desc, id desc
      ) latest group by verdict
    `);
    const out: Record<FitVerdict, number> = {
      ready: 0,
      stretch: 0,
      not_yet: 0,
    };
    for (const r of rows) out[r.verdict] = r.n;
    return out;
  }

  // Calls and money by task: all time and this calendar month (UTC, as
  // the budget counts it)
  async costs(): Promise<TaskCost[]> {
    const { rows } = await this.db.execute<{
      task: string;
      calls: number;
      failed: number;
      cost: string;
      month_cost: string;
      month_calls: number;
      avg_cost: string | null;
    }>(sql`
      select task,
        count(*)::int as calls,
        count(*) filter (where status <> 'ok')::int as failed,
        coalesce(sum(cost_usd), 0)::text as cost,
        coalesce(sum(cost_usd) filter (where created_at >= ${MONTH}), 0)::text as month_cost,
        (count(*) filter (where created_at >= ${MONTH}))::int as month_calls,
        (avg(cost_usd) filter (where status = 'ok'))::text as avg_cost
      from llm_calls
      group by task
      order by sum(cost_usd) desc, task
    `);
    return rows.map((r) => ({
      task: r.task,
      calls: r.calls,
      failed: r.failed,
      costUsd: Number(r.cost),
      monthCostUsd: Number(r.month_cost),
      monthCalls: r.month_calls,
      avgCostUsd: r.avg_cost === null ? null : Number(r.avg_cost),
    }));
  }

  // This month's spend day by day: a jump in the balance is one of these
  // days, and the task in it says what ran (a sync's readings, not the
  // resume tailored at that moment)
  async costsByDay(): Promise<DayCost[]> {
    const { rows } = await this.db.execute<{
      day: string;
      task: string;
      calls: number;
      cost: string;
    }>(sql`
      select to_char(created_at at time zone 'utc', 'YYYY-MM-DD') as day, task,
        count(*)::int as calls,
        coalesce(sum(cost_usd), 0)::text as cost
      from llm_calls
      where created_at >= ${MONTH}
      group by 1, 2
      order by 1 desc, sum(cost_usd) desc, task
    `);
    const days = new Map<string, DayCost>();
    for (const r of rows) {
      const day = days.get(r.day) ?? { day: r.day, totalUsd: 0, byTask: [] };
      day.byTask.push({
        task: r.task,
        calls: r.calls,
        costUsd: Number(r.cost),
      });
      day.totalUsd += Number(r.cost);
      days.set(r.day, day);
    }
    return [...days.values()];
  }
}
