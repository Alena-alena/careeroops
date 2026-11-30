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
    // One level, or a range as the title gives it ("mid|senior" for
    // "Middle/Senior"): the reader has to name the same set
    level: string;
    workMode: string;
    // Countries and regions as written ("Poland", "EU", "Worldwide"), or
    // "Not stated"
    where: string[];
    // Required skills from the requirements list only (not from the
    // duties). Alternatives are one entry, "React | Vue": any of them counts
    mustHave: string[];
    // Skills the posting lists as a plus (nice to have, preferred, bonus),
    // the same format. Not scored yet: the reader without AI doesn't split
    // them out
    niceToHave?: string[];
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

export const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

// "mid|senior" → ["mid", "senior"]
export const levels = (level: string) => level.split('|').map((l) => l.trim());

const key = (skill: string) => skillKey(normalizeSkill(skill.trim()));

// A labelled skill entry → the dictionary keys of its alternatives
const alternatives = (entry: string) => entry.split('|').map(key);

// The labelled countries, regions expanded the way the reader expands them
export function labelledCountries(where: string[]): string[] {
  return countriesIn(where.filter((w) => !/^not stated$/i.test(w)).join(', '));
}

export function score(
  jobs: LabelledJob[],
  read: (p: Posting) => Reading,
): { fields: FieldScores; jobs: JobResult[] } {
  const results: JobResult[] = [];
  // Precision counts found skills that the label asks for (as any
  // alternative); recall counts label entries with any alternative found.
  // Every alternative found counts as right, so naming all of a group
  // costs nothing: the posting accepts each of them
  let correct = 0;
  let found = 0;
  let hit = 0;
  let required = 0;
  for (const job of jobs) {
    const got = read(job);
    const expectedWhere = labelledCountries(job.label.where);
    // Compared by the dictionary's key, so "Postgres" and "PostgreSQL" agree
    const want = job.label.mustHave.map((entry) => ({
      entry,
      keys: alternatives(entry),
    }));
    const have = new Map(got.mustHave.map((s) => [key(s), s]));
    const wanted = new Set(want.flatMap((w) => w.keys));
    const missed = want.filter((w) => !w.keys.some((k) => have.has(k)));
    correct += [...have.keys()].filter((k) => wanted.has(k)).length;
    found += have.size;
    hit += want.length - missed.length;
    required += want.length;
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
        missed: missed.map((w) => w.entry),
        extra: [...have].filter(([k]) => !wanted.has(k)).map(([, s]) => s),
      },
    });
  }
  const n = results.length || 1;
  const share = (ok: (r: JobResult) => boolean) =>
    results.filter(ok).length / n;
  const precision = found ? correct / found : 0;
  const recall = required ? hit / required : 0;
  return {
    fields: {
      role: share((r) => r.role[0] === r.role[1]),
      level: share((r) => sameSet(levels(r.level[0]), levels(r.level[1]))),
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
