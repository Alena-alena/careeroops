import { skillKey, normalizeSkill } from '../profile/skills.js';
import { countriesIn, type Posting, type Reading } from './baseline.js';

// One labelled posting of eval/jobs.jsonl: the posting as it was when
// labelled (so a closed or edited job doesn't change the set) and how I
// read it by hand
export type LabelledJob = Posting & {
  id: number;
  company: string;
  label: {
    role: string;
    level: string;
    workMode: string;
    // Countries and regions as written ("Poland", "EU", "Worldwide"), or
    // "Not stated"
    where: string[];
    mustHave: string[];
    note?: string;
    // Who labelled it: "olena" by hand, or "claude" when the model drafted
    // it (then the set measures agreement with that reading, not truth)
    labelledBy?: string;
  };
};

export type FieldScores = {
  // Share of postings read exactly as labelled, 0–1
  role: number;
  level: number;
  workMode: number;
  // Where from: the share read exactly, and the mean overlap of the two
  // country sets (Jaccard), since "Europe" vs a list of 30 countries is
  // mostly right
  whereExact: number;
  whereOverlap: number;
  // Must-have skills over all postings: precision (found ones that are
  // required), recall (required ones found), F1
  skills: { precision: number; recall: number; f1: number };
};

export type JobResult = {
  id: number;
  title: string;
  role: [expected: string, got: string];
  level: [expected: string, got: string];
  workMode: [expected: string, got: string];
  where: { expected: string[]; got: string[]; overlap: number };
  skills: { missed: string[]; extra: string[] };
};

const jaccard = (a: string[], b: string[]) => {
  if (!a.length && !b.length) return 1;
  const sa = new Set(a);
  const shared = b.filter((x) => sa.has(x)).length;
  return shared / new Set([...a, ...b]).size;
};

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

// The labelled countries, regions expanded the way the reader expands them
export function labelledCountries(where: string[]): string[] {
  return countriesIn(where.filter((w) => !/^not stated$/i.test(w)).join(', '));
}

export function score(
  jobs: LabelledJob[],
  read: (p: Posting) => Reading,
): { fields: FieldScores; jobs: JobResult[] } {
  const results: JobResult[] = [];
  let tp = 0;
  let found = 0;
  let required = 0;
  for (const job of jobs) {
    const got = read(job);
    const expectedWhere = labelledCountries(job.label.where);
    // Compared by the dictionary's key, so "Postgres" and "PostgreSQL" agree
    const want = new Map(
      job.label.mustHave.map((s) => [skillKey(normalizeSkill(s)), s]),
    );
    const have = new Map(
      got.mustHave.map((s) => [skillKey(normalizeSkill(s)), s]),
    );
    const hits = [...have.keys()].filter((k) => want.has(k)).length;
    tp += hits;
    found += have.size;
    required += want.size;
    results.push({
      id: job.id,
      title: job.title,
      role: [job.label.role, got.role],
      level: [job.label.level, got.level],
      workMode: [job.label.workMode, got.workMode],
      where: {
        expected: expectedWhere,
        got: got.where,
        overlap: jaccard(expectedWhere, got.where),
      },
      skills: {
        missed: [...want].filter(([k]) => !have.has(k)).map(([, s]) => s),
        extra: [...have].filter(([k]) => !want.has(k)).map(([, s]) => s),
      },
    });
  }
  const n = results.length || 1;
  const share = (ok: (r: JobResult) => boolean) =>
    results.filter(ok).length / n;
  const precision = found ? tp / found : 0;
  const recall = required ? tp / required : 0;
  return {
    fields: {
      role: share((r) => r.role[0] === r.role[1]),
      level: share((r) => r.level[0] === r.level[1]),
      workMode: share((r) => r.workMode[0] === r.workMode[1]),
      whereExact: share((r) => sameSet(r.where.expected, r.where.got)),
      whereOverlap: results.reduce((s, r) => s + r.where.overlap, 0) / n,
      skills: {
        precision,
        recall,
        f1:
          precision + recall
            ? (2 * precision * recall) / (precision + recall)
            : 0,
      },
    },
    jobs: results,
  };
}
