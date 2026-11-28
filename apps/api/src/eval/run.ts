// pnpm --filter @careeroops/api eval
//
// Measures the reader without AI against the labelled postings in
// apps/api/eval/jobs.jsonl, prints the accuracy per field and saves the
// run to eval/runs/, so later runs (a better rule, the model) compare with
// it. Reads files only: no database, no network.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MATCHER_VERSION } from '../matching/score.js';
import { baselineReader } from './baseline.js';
import { score, type LabelledJob } from './metrics.js';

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

const { fields, jobs: results } = score(jobs, baselineReader());
const pct = (x: number) => `${Math.round(x * 100)}%`;
console.log(`Baseline without AI on ${jobs.length} labelled postings\n`);
console.table({
  role: pct(fields.role),
  level: pct(fields.level),
  'work format': pct(fields.workMode),
  'where from (exact)': pct(fields.whereExact),
  'where from (overlap)': pct(fields.whereOverlap),
  'must-haves precision': pct(fields.skills.precision),
  'must-haves recall': pct(fields.skills.recall),
  'must-haves F1': pct(fields.skills.f1),
});

const at = new Date().toISOString();
// The commit the reader came from: the baseline's own rules (roleOf,
// levelOf) aren't covered by MATCHER_VERSION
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
const file = resolve(
  dir,
  'runs',
  `${at.slice(0, 16).replace(':', '-')}-baseline.json`,
);
writeFileSync(
  file,
  `${JSON.stringify(
    {
      at,
      reader: 'baseline',
      matcherVersion: MATCHER_VERSION,
      commit,
      postings: jobs.length,
      fields,
      jobs: results,
    },
    null,
    2,
  )}\n`,
);
console.log(`\nSaved ${file.slice(file.indexOf('eval/'))}`);
