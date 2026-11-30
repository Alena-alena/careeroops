// pnpm --filter @careeroops/api eval            the baseline without AI
// pnpm --filter @careeroops/api eval --model    the model next to it
//
// Measures a reader against the labelled postings in apps/api/eval/jobs.jsonl,
// prints the accuracy per field and saves the run to eval/runs/, so later
// runs (a better rule, another prompt or model) compare with it. The
// baseline reads files only. --model reads every posting through the AI
// service (AI_URL, AI_INTERNAL_TOKEN from the root .env; start it with
// `pnpm dev:ai`): with AI_PROVIDER=openai that costs about a cent.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { validateEnv } from '../config/env.js';
import { MATCHER_VERSION } from '../matching/score.js';
import { baselineReader } from './baseline.js';
import { score, type FieldScores, type LabelledJob } from './metrics.js';
import { readWithModel, UNREAD } from './model-reader.js';

const dir = resolve(import.meta.dirname, '../../eval');
const jobs: LabelledJob[] = readFileSync(resolve(dir, 'jobs.jsonl'), 'utf8')
  .split('\n')
  // Line numbers count blank lines too, as an editor does
  .map((line) => line.trim())
  .flatMap((line, i) => (line ? [{ line, i }] : []))
  .map(({ line, i }) => {
    try {
      return JSON.parse(line) as LabelledJob;
    } catch (err) {
      throw new Error(`eval/jobs.jsonl, line ${i + 1}: ${String(err)}`);
    }
  });

if (!jobs.length) {
  console.log('No labelled postings in eval/jobs.jsonl yet.');
  process.exit(0);
}

const withModel = process.argv.includes('--model');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const rows = (f: FieldScores) => ({
  role: pct(f.role),
  level: pct(f.level),
  'work format': pct(f.workMode),
  'where from (exact)': pct(f.whereExact),
  'where from (overlap)': pct(f.whereOverlap),
  'must-haves precision': pct(f.skills.precision),
  'must-haves recall': pct(f.skills.recall),
  'must-haves F1': pct(f.skills.f1),
});

const at = new Date().toISOString();
// The commit the reader came from: the baseline's own rules (roleOf,
// levelOf) and the prompt aren't covered by MATCHER_VERSION
const commit = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
})();
mkdirSync(resolve(dir, 'runs'), { recursive: true });
// Date and time, so a second run the same day doesn't replace the first
const save = (reader: string, body: Record<string, unknown>) => {
  const file = resolve(
    dir,
    'runs',
    `${at.slice(0, 16).replace(':', '-')}-${reader}.json`,
  );
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        at,
        reader,
        matcherVersion: MATCHER_VERSION,
        commit,
        postings: jobs.length,
        ...body,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Saved ${file.slice(file.indexOf('eval/'))}`);
};

const baseline = score(jobs, baselineReader());

if (!withModel) {
  console.log(`Baseline without AI on ${jobs.length} labelled postings\n`);
  console.table(rows(baseline.fields));
  save('baseline', { fields: baseline.fields, jobs: baseline.jobs });
} else {
  expand(config({ path: resolve(dir, '../../../.env'), quiet: true }));
  const env = validateEnv(process.env);
  console.log(`Reading ${jobs.length} labelled postings with the model…`);
  const run = await readWithModel(jobs, env);
  if (run.model === 'fake') {
    console.error(
      'The AI service answers with the fake provider: its placeholders say nothing about a model. ' +
        'Set AI_PROVIDER=openai and AI_OPENAI_API_KEY in .env and restart `pnpm dev:ai`.',
    );
    process.exit(1);
  }
  const model = score(
    jobs,
    (p) => run.readings.get((p as LabelledJob).id) ?? UNREAD,
  );
  console.log(
    `\n${run.model ?? 'model'} (${run.promptVersion ?? '?'}) against the baseline without AI\n`,
  );
  const b = rows(baseline.fields);
  const m = rows(model.fields);
  console.table(
    Object.fromEntries(
      Object.keys(b).map((k) => [
        k,
        {
          baseline: b[k as keyof typeof b],
          model: m[k as keyof typeof m],
        },
      ]),
    ),
  );
  const latency = [...run.latencyMs].sort((x, y) => x - y);
  const median = latency[Math.floor(latency.length / 2)] ?? 0;
  console.log(
    `Cost $${run.costUsd.toFixed(4)} for ${jobs.length} postings ($${(run.costUsd / jobs.length).toFixed(5)} each), ` +
      `${run.inputTokens} input and ${run.outputTokens} output tokens, median ${median} ms` +
      (run.failures.length ? `, ${run.failures.length} failed` : ''),
  );
  for (const f of run.failures)
    console.log(`  #${f.id}: ${f.code} ${f.message}`);
  save('model', {
    model: run.model,
    promptVersion: run.promptVersion,
    costUsd: run.costUsd,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    medianLatencyMs: median,
    failures: run.failures,
    baseline: baseline.fields,
    fields: model.fields,
    jobs: model.jobs.map((r) => ({
      ...r,
      // What the model answered, to see why a field missed
      answer: run.answers.get(r.id)?.data ?? null,
    })),
  });
}
