// pnpm --filter @careeroops/api eval            the baseline without AI
// pnpm --filter @careeroops/api eval --model    the model next to it
// pnpm --filter @careeroops/api eval --model --prompt extract_job/v1 --prompt extract_job/v2
//                                               two prompt versions on the
//                                               same postings, side by side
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
import { changes } from './compare.js';
import { readWithModel, UNREAD, type ModelRun } from './model-reader.js';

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
// --prompt extract_job/v1 (or --prompt=extract_job/v1), once per version
const prompts = process.argv.flatMap((arg, i, all) =>
  arg === '--prompt'
    ? all[i + 1] && !all[i + 1].startsWith('--')
      ? [all[i + 1]]
      : []
    : arg.startsWith('--prompt=')
      ? [arg.slice('--prompt='.length)]
      : [],
);
if (prompts.length && !withModel) {
  console.error(
    '--prompt needs --model: a prompt version is read by the model',
  );
  process.exit(1);
}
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
  if (prompts.length > 1) {
    await compare(env);
    process.exit(0);
  }
  console.log(`Reading ${jobs.length} labelled postings with the model…`);
  const run = await readWithModel(jobs, env, 4, prompts[0]);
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

// Two or more prompt versions on the same postings: the fields side by
// side, then posting by posting what each later version fixed and broke
// against the first. Saved as one -compare.json run, apart from the
// -model.json runs the AI quality page reads: an old version measured
// again must not become "the latest reading accuracy".
async function compare(env: ReturnType<typeof validateEnv>): Promise<void> {
  const runs: {
    version: string;
    run: ModelRun;
    scored: ReturnType<typeof score>;
  }[] = [];
  for (const version of prompts) {
    console.log(`Reading ${jobs.length} labelled postings with ${version}…`);
    const run = await readWithModel(jobs, env, 4, version);
    if (run.model === 'fake') {
      console.error(
        'The AI service answers with the fake provider: set AI_PROVIDER=openai and restart it.',
      );
      process.exit(1);
    }
    runs.push({
      version,
      run,
      scored: score(
        jobs,
        (p) => run.readings.get((p as LabelledJob).id) ?? UNREAD,
      ),
    });
  }
  const b = rows(baseline.fields);
  const columns = runs.map((r) => ({
    version: r.version,
    rows: rows(r.scored.fields),
  }));
  console.log(`\n${runs[0].run.model ?? 'model'} on ${jobs.length} postings\n`);
  console.table(
    Object.fromEntries(
      Object.keys(b).map((k) => [
        k,
        Object.fromEntries([
          ['baseline', b[k as keyof typeof b]],
          ...columns.map((c) => [c.version, c.rows[k as keyof typeof b]]),
        ]),
      ]),
    ),
  );
  for (const r of runs) {
    console.log(
      `${r.version}: $${r.run.costUsd.toFixed(4)}, ${r.run.outputTokens} output tokens` +
        (r.run.failures.length ? `, ${r.run.failures.length} failed` : ''),
    );
  }
  const first = runs[0];
  const diffs = runs.slice(1).map((r) => ({
    version: r.version,
    changes: changes(first.scored.jobs, r.scored.jobs),
  }));
  for (const d of diffs) {
    const better = d.changes.filter((c) => c.fixed.length).length;
    const worse = d.changes.filter((c) => c.broken.length).length;
    console.log(
      `\n${d.version} against ${first.version}: better on ${better} postings, worse on ${worse}`,
    );
    for (const c of d.changes) {
      const parts = [
        c.fixed.length ? `fixed ${c.fixed.join(', ')}` : '',
        c.broken.length ? `broke ${c.broken.join(', ')}` : '',
      ].filter(Boolean);
      console.log(`  #${c.id} ${c.title}: ${parts.join('; ')}`);
    }
  }
  save('compare', {
    model: first.run.model,
    baseline: baseline.fields,
    versions: runs.map((r) => ({
      promptVersion: r.version,
      costUsd: r.run.costUsd,
      inputTokens: r.run.inputTokens,
      outputTokens: r.run.outputTokens,
      failures: r.run.failures,
      fields: r.scored.fields,
    })),
    changes: diffs,
  });
}
