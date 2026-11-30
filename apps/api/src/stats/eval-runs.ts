import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FieldScores } from '../eval/metrics.js';

// The latest eval run with the model (pnpm eval --model), as the AI
// quality page shows it: per-field accuracy next to the baseline without
// AI, and what the run was. The runs are files in apps/api/eval/runs,
// committed with the code, so the page shows the run the code was
// measured with.
export type EvalRun = {
  at: string;
  file: string;
  model: string | null;
  promptVersion: string | null;
  postings: number;
  costUsd: number | null;
  fields: FieldScores;
  baseline: FieldScores | null;
};

export const RUNS_DIR = resolve(import.meta.dirname, '../../eval/runs');

// Null when no model run is saved (only baseline runs, or none)
export async function latestModelRun(dir = RUNS_DIR): Promise<EvalRun | null> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  // The names start with the run's time, so the newest sorts last
  const latest = names
    .filter((n) => n.endsWith('-model.json'))
    .sort()
    .at(-1);
  if (!latest) return null;
  try {
    const run = JSON.parse(await readFile(resolve(dir, latest), 'utf8')) as {
      at: string;
      model?: string;
      promptVersion?: string;
      postings: number;
      costUsd?: number;
      fields: FieldScores;
      baseline?: FieldScores;
    };
    return {
      at: run.at,
      file: latest,
      model: run.model ?? null,
      promptVersion: run.promptVersion ?? null,
      postings: run.postings,
      costUsd: run.costUsd ?? null,
      fields: run.fields,
      baseline: run.baseline ?? null,
    };
  } catch {
    // A file cut short or hand-edited: no run rather than a 500
    return null;
  }
}
