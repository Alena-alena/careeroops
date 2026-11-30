import { levels, sameSet, type JobResult } from './metrics.js';

// Comparing two readers (two prompt versions) posting by posting: which
// fields the second one gets right that the first got wrong, and the other
// way round. The field rates say how much better; this says where, which
// is what a prompt change is judged on: a fix that breaks two other
// postings is no fix.

export const FIELDS = [
  'role',
  'level',
  'work format',
  'where from',
  'must-haves',
] as const;
export type Field = (typeof FIELDS)[number];

// Each field right as the metrics count it; must-haves: none missed and
// none extra
export function rightFields(r: JobResult): Set<Field> {
  const right = new Set<Field>();
  if (r.role[0] === r.role[1]) right.add('role');
  if (sameSet(levels(r.level[0]), levels(r.level[1]))) right.add('level');
  if (r.workMode[0] === r.workMode[1]) right.add('work format');
  if (sameSet(r.where.expected, r.where.got)) right.add('where from');
  if (!r.skills.missed.length && !r.skills.extra.length)
    right.add('must-haves');
  return right;
}

export type PostingChange = {
  id: number;
  title: string;
  fixed: Field[];
  broken: Field[];
};

// The postings where the second reader differs from the first, in the
// first's order; a posting either one didn't read at all is left out
export function changes(
  before: JobResult[],
  after: JobResult[],
): PostingChange[] {
  const byId = new Map(after.map((r) => [r.id, r]));
  const out: PostingChange[] = [];
  for (const a of before) {
    const b = byId.get(a.id);
    if (!b) continue;
    const was = rightFields(a);
    const now = rightFields(b);
    const fixed = FIELDS.filter((f) => !was.has(f) && now.has(f));
    const broken = FIELDS.filter((f) => was.has(f) && !now.has(f));
    if (fixed.length || broken.length) {
      out.push({ id: a.id, title: a.title, fixed, broken });
    }
  }
  return out;
}
