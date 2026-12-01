import type { FitVerdict } from '../ai/extraction.js';

// One verdict I rated: what the AI said then, and what I think
export type Rated = {
  assessmentId: number;
  jobId: number;
  title: string;
  aiVerdict: FitVerdict;
  // My verdict: the AI's own when I agreed, the one I picked when not
  mine: FitVerdict;
  comment: string | null;
};

export type VersionResult = {
  promptVersion: string;
  // jobId → the verdict this version gave, or null when the call failed
  verdicts: Map<number, FitVerdict | null>;
};

export type Agreement = {
  promptVersion: string;
  rated: number;
  agreed: number;
  failed: number;
  rate: number | null;
};

// How often a prompt version gives my verdict, on the jobs I rated. A failed
// call counts as a disagreement: a version that fails more is worse
export function agreement(rated: Rated[], result: VersionResult): Agreement {
  let agreed = 0;
  let failed = 0;
  for (const r of rated) {
    const v = result.verdicts.get(r.jobId) ?? null;
    if (v === null) failed++;
    else if (v === r.mine) agreed++;
  }
  return {
    promptVersion: result.promptVersion,
    rated: rated.length,
    agreed,
    failed,
    rate: rated.length ? agreed / rated.length : null,
  };
}

// The jobs where two versions gave different verdicts, with mine, to read
// what the change did
export function flips(
  rated: Rated[],
  before: VersionResult,
  after: VersionResult,
) {
  return rated.flatMap((r) => {
    const a = before.verdicts.get(r.jobId) ?? null;
    const b = after.verdicts.get(r.jobId) ?? null;
    return a === b
      ? []
      : [
          {
            jobId: r.jobId,
            title: r.title,
            mine: r.mine,
            before: a,
            after: b,
            comment: r.comment,
          },
        ];
  });
}
