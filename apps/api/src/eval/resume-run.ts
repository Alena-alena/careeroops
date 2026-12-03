// pnpm --filter @careeroops/api eval:resume [--jobs 10] [--prompt tailor_resume/v2 …]
//
// How well tailored resumes stand on my facts (S2, step 6). Writes a resume
// for the jobs I'd most likely apply to (the newest with a Ready or Stretch
// verdict), once per prompt version, against the profile as it is now, and
// counts per version: answers refused after the retry, answers that needed
// the retry, lines whose words mostly don't come from their facts, lines
// filed under another company's role, the job's must-haves the skills
// cover, and how many of my facts are used. Prints the lines worth reading
// and saves the run to eval/runs/. Needs the database and the AI service
// with a real model (AI_PROVIDER=openai): about $0.0016 per job per version.
// The calls skip AiService, so nothing is stored and they aren't in
// llm_calls: the run file records them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AiClient, AiError } from '../ai/ai-client.js';
import { FitRepository } from '../ai/fit.repository.js';
import { pool } from '../ai/pool.js';
import { validateEnv, type Env } from '../config/env.js';
import { createPool } from '../db/db.module.js';
import * as schema from '../db/schema.js';
import {
  checkResume,
  summarize,
  type ResumeReport,
} from './resume-grounding.js';

const PER_JOB_USD = 0.0016;
const dir = resolve(import.meta.dirname, '../../eval');
const args = process.argv.slice(2);
const values = (name: string) =>
  args.flatMap((arg, i) =>
    arg === `--${name}` && args[i + 1]
      ? [args[i + 1]]
      : arg.startsWith(`--${name}=`)
        ? [arg.slice(name.length + 3)]
        : [],
  );
const limit = Number(values('jobs')[0] ?? 10);
if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
  console.error('--jobs takes a number from 1 to 50');
  process.exit(1);
}
// No --prompt: the service's current version
const prompts: (string | undefined)[] = values('prompt').length
  ? values('prompt')
  : [undefined];

expand(config({ path: resolve(dir, '../../../.env'), quiet: true }));
const env = validateEnv(process.env);
const pg = createPool(env.DATABASE_URL);
const db = drizzle({ client: pg, schema, casing: 'snake_case' });
const repo = new FitRepository(db);
const client = new AiClient({
  get: (key: keyof Env) => env[key],
} as unknown as ConfigService<Env, true>);

// The jobs I'd apply to: open, read, the latest verdict Ready or Stretch
const { rows: picked } = await db.execute<{
  job_id: number;
  title: string;
}>(sql`
  select job_id, title from (
    select distinct on (fa.job_id) fa.job_id, j.title, fa.verdict, fa.created_at
    from fit_assessments fa
    join jobs j on j.id = fa.job_id
    where j.closed_at is null and j.duplicate_of_id is null
    order by fa.job_id, fa.created_at desc
  ) latest
  where verdict in ('ready', 'stretch')
  order by created_at desc
  limit ${limit}
`);
if (!picked.length) {
  console.log('No open job with a Ready or Stretch verdict to write for.');
  await pg.end();
  process.exit(0);
}

const profile = await repo.profile();
if (!profile.facts.length) {
  console.log('The profile has no facts: a resume is written from them.');
  await pg.end();
  process.exit(0);
}
console.log(
  `${picked.length} jobs × ${prompts.length} versions: about $${(picked.length * prompts.length * PER_JOB_USD).toFixed(3)}\n`,
);

type Result =
  | {
      jobId: number;
      title: string;
      report: ResumeReport;
      attempts: number;
      costUsd: number;
    }
  | { jobId: number; title: string; refused: string; costUsd: number };

const runs: {
  promptVersion: string;
  model: string | null;
  results: Result[];
}[] = [];
for (const version of prompts) {
  const run = {
    promptVersion: version ?? '(current)',
    model: null as string | null,
    results: [] as Result[],
  };
  await pool(picked, 4, async (p) => {
    const job = await repo.job(p.job_id);
    if (typeof job === 'string') return;
    try {
      const answer = await client.tailorResume(
        {
          title: job.title,
          company: job.company,
          extraction: job.extraction,
          facts: profile.facts,
          skills: profile.skills,
          targetRoles: profile.targetRoles,
          dryRun: false,
        },
        version,
        // As the app sends it: v4 reads the posting's responsibilities
        await repo.posting(job.id),
      );
      run.model = answer.model;
      run.promptVersion = answer.prompt_version;
      run.results.push({
        jobId: job.id,
        title: job.title,
        report: checkResume(
          answer.resume!,
          profile.facts,
          job.extraction.must_have,
        ),
        attempts: answer.attempts,
        costUsd: answer.cost_usd,
      });
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      // Not configured or unreachable: no point writing the rest
      if (err.code === 'ai_not_configured' || err.code === 'ai_unavailable') {
        throw err;
      }
      run.results.push({
        jobId: job.id,
        title: job.title,
        refused: `${err.code}: ${err.reason ?? err.message}`.slice(0, 300),
        costUsd: err.spent?.costUsd ?? 0,
      });
    }
  });
  if (run.model === 'fake') {
    console.error(
      'The AI service answers with the fake provider: set AI_PROVIDER=openai in .env and restart it.',
    );
    await pg.end();
    process.exit(1);
  }
  runs.push(run);
}

const summaries = runs.map((r) => summarize(r.promptVersion, r.results));
const pct = (n: number | null) =>
  n === null ? '–' : `${Math.round(n * 100)}%`;
console.table(
  Object.fromEntries(
    summaries.map((s) => [
      s.promptVersion,
      {
        jobs: s.jobs,
        refused: s.refused,
        retried: s.retried,
        lines: s.lines,
        'weak lines': `${s.weak} (${pct(s.lines ? s.weak / s.lines : null)})`,
        misplaced: s.misplaced,
        'must-haves': pct(s.mustHaveRate),
        'facts used': pct(s.factsUsedRate),
        cost: `$${s.costUsd.toFixed(4)}`,
      },
    ]),
  ),
);

// The lines to read, from the last version run
const last = runs[runs.length - 1];
const toRead = last.results.flatMap((r) =>
  'report' in r
    ? [
        ...r.report.misplaced.map((m) => ({
          job: r.title.slice(0, 40),
          why: `misplaced: names ${m.names}`,
          line: `${m.where}: ${m.text}`.slice(0, 120),
        })),
        ...r.report.weak.map((w) => ({
          job: r.title.slice(0, 40),
          why: `weak: ${Math.round(w.support * 100)}% of words in facts ${w.factIds.join(', ')}`,
          line: `${w.where}: ${w.text}`.slice(0, 120),
        })),
      ]
    : [{ job: r.title.slice(0, 40), why: 'refused', line: r.refused }],
);
if (toRead.length) {
  console.log(`\nWorth reading (${last.promptVersion}):`);
  console.table(toRead.slice(0, 20));
}

const at = new Date().toISOString();
mkdirSync(resolve(dir, 'runs'), { recursive: true });
const file = resolve(
  dir,
  'runs',
  `${at.slice(0, 16).replace(':', '-')}-resume-grounding.json`,
);
writeFileSync(
  file,
  `${JSON.stringify(
    {
      at,
      reader: 'resume-grounding',
      model: last.model,
      profileVersion: profile.version,
      versions: runs.map((r, i) => ({ ...summaries[i], results: r.results })),
    },
    null,
    2,
  )}\n`,
);
console.log(`\nSaved ${file.slice(file.indexOf('eval/'))}`);
await pg.end();
