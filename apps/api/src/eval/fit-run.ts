// pnpm --filter @careeroops/api eval:fit --prompt assess_fit/v1 --prompt assess_fit/v2
//
// Compares assess_fit prompt versions on the jobs I rated (Agree / Disagree,
// M7): each version assesses every rated job again, against the profile as
// it is now, and the run counts how often it gives my verdict. Prints the
// agreement per version and the jobs whose verdict changed, and saves the
// run to eval/runs/. Needs the database and the AI service with a real
// model (AI_PROVIDER=openai): about $0.0008 per job per version. The calls
// skip AiService, so they aren't in llm_calls: the run file records them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AiClient, AiError } from '../ai/ai-client.js';
import type { FitVerdict } from '../ai/extraction.js';
import { FitRepository } from '../ai/fit.repository.js';
import { pool } from '../ai/pool.js';
import { validateEnv, type Env } from '../config/env.js';
import { createPool } from '../db/db.module.js';
import * as schema from '../db/schema.js';
import {
  agreement,
  flips,
  type Rated,
  type VersionResult,
} from './fit-agreement.js';

const dir = resolve(import.meta.dirname, '../../eval');
const prompts = process.argv.flatMap((arg, i, all) =>
  arg === '--prompt' && all[i + 1]
    ? [all[i + 1]]
    : arg.startsWith('--prompt=')
      ? [arg.slice('--prompt='.length)]
      : [],
);
if (!prompts.length) {
  console.error(
    'Name the versions: --prompt assess_fit/v1 --prompt assess_fit/v2',
  );
  process.exit(1);
}

expand(config({ path: resolve(dir, '../../../.env'), quiet: true }));
const env = validateEnv(process.env);
const pg = createPool(env.DATABASE_URL);
const db = drizzle({ client: pg, schema, casing: 'snake_case' });
const repo = new FitRepository(db);
const client = new AiClient({
  get: (key: keyof Env) => env[key],
} as unknown as ConfigService<Env, true>);

// Every rating, with the verdict the AI gave when I rated it
const { rows } = await db.execute<{
  assessment_id: number;
  job_id: number;
  title: string;
  verdict: FitVerdict;
  agree: boolean;
  my_verdict: FitVerdict | null;
  comment: string | null;
}>(sql`
  select fa.id as assessment_id, fa.job_id, j.title, fa.verdict,
         fb.agree, fb.my_verdict, fb.comment
  from fit_feedback fb
  join fit_assessments fa on fa.id = fb.assessment_id
  join jobs j on j.id = fa.job_id
  order by fb.updated_at
`);
const rated: Rated[] = rows.map((r) => ({
  assessmentId: r.assessment_id,
  jobId: r.job_id,
  title: r.title,
  aiVerdict: r.verdict,
  // The table's CHECK: my_verdict is set exactly when I disagreed
  mine: r.agree ? r.verdict : (r.my_verdict as FitVerdict),
  comment: r.comment,
}));
if (!rated.length) {
  console.log(
    'No rated verdicts yet: press Agree or Disagree on assessed jobs first.',
  );
  await pg.end();
  process.exit(0);
}

const profile = await repo.profile();
console.log(
  `${rated.length} rated jobs × ${prompts.length} versions: about $${(rated.length * prompts.length * 0.0008).toFixed(3)}\n`,
);

type Run = VersionResult & {
  costUsd: number;
  model: string | null;
  failures: string[];
};
const runs: Run[] = [];
for (const version of prompts) {
  const run: Run = {
    promptVersion: version,
    verdicts: new Map(),
    costUsd: 0,
    model: null,
    failures: [],
  };
  await pool(rated, 4, async (r) => {
    const job = await repo.job(r.jobId);
    if (typeof job === 'string') {
      run.verdicts.set(r.jobId, null);
      run.failures.push(`${r.jobId}: ${job}`);
      return;
    }
    try {
      const answer = await client.assessFit(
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
      );
      run.verdicts.set(r.jobId, answer.assessment?.verdict ?? null);
      run.costUsd += answer.cost_usd;
      run.model = answer.model;
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      // Not configured or unreachable: no point assessing the rest
      if (err.code === 'ai_not_configured' || err.code === 'ai_unavailable') {
        throw err;
      }
      run.verdicts.set(r.jobId, null);
      run.failures.push(`${r.jobId}: ${err.code}`);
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

const results = runs.map((run) => agreement(rated, run));
console.table(
  Object.fromEntries(
    results.map((a, i) => [
      a.promptVersion,
      {
        agreement: a.rate === null ? '–' : `${Math.round(a.rate * 100)}%`,
        agreed: `${a.agreed} of ${a.rated}`,
        failed: a.failed,
        cost: `$${runs[i].costUsd.toFixed(4)}`,
      },
    ]),
  ),
);
const first = runs[0];
const last = runs[runs.length - 1];
const changed = runs.length > 1 ? flips(rated, first, last) : [];
if (changed.length) {
  console.log(
    `\nVerdicts that changed from ${first.promptVersion} to ${last.promptVersion}:`,
  );
  console.table(
    changed.map((c) => ({
      job: c.title.slice(0, 50),
      mine: c.mine,
      before: c.before,
      after: c.after,
    })),
  );
}

const at = new Date().toISOString();
mkdirSync(resolve(dir, 'runs'), { recursive: true });
const file = resolve(
  dir,
  'runs',
  `${at.slice(0, 16).replace(':', '-')}-fit-compare.json`,
);
writeFileSync(
  file,
  `${JSON.stringify(
    {
      at,
      reader: 'fit-compare',
      model: first.model,
      profileVersion: profile.version,
      rated: rated.length,
      versions: results.map((a, i) => ({
        ...a,
        costUsd: runs[i].costUsd,
        failures: runs[i].failures,
      })),
      changed,
    },
    null,
    2,
  )}\n`,
);
console.log(`\nSaved ${file.slice(file.indexOf('eval/'))}`);
await pg.end();
