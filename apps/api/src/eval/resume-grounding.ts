import type { TailoredResume } from '../ai/extraction.js';

// How well a tailored resume stands on my facts (S2, step 6). The AI
// service already refuses an unknown fact id, an invented number or a
// foreign skill, so those can't reach here. This looks for what those
// checks let through, by other means than the ones the model is held to:
// - a weak line: few of its words come from the facts it cites, so it may
//   say more than they do;
// - a misplaced line: under one role, citing a fact that names the company
//   of another role (an achievement filed under the wrong job);
// - the job's must-haves the resume's skills name, and how many of my
//   facts it uses at all.
// Each is a reason to read the line, not proof it is wrong.

// about: a role's project, which a line may draw on as well
export type Fact = { id: number; kind: string; text: string; about?: string };

export type LineCheck = {
  where: string;
  text: string;
  factIds: number[];
  // Share of the line's words found in its facts, 0–1
  support: number;
};

export type ResumeReport = {
  lines: number;
  weak: LineCheck[];
  misplaced: { where: string; text: string; names: string }[];
  // Must-have groups any of whose skills the resume lists, of all groups
  mustHaves: { met: number; of: number };
  // Non-role facts cited at least once, of all non-role facts
  factsUsed: { used: number; of: number };
};

// Below this share of supported words, a line is worth a look. The summary
// sums up several facts in new words ("frontend lead", "fast pipelines"),
// so it is held to a lower bar
export const WEAK = 0.5;
export const WEAK_SUMMARY = 0.3;

// Short and common words say nothing about support
const STOP = new Set([
  'with',
  'from',
  'into',
  'that',
  'this',
  'their',
  'across',
  'using',
  'used',
  'over',
  'through',
  'while',
  'within',
  'for',
  'and',
  'the',
  'which',
  'including',
]);

// A word's rough stem: lower case, without -ing, -ed, -es, -s, so "built"
// and "building" differ but "teams" and "team" don't
const stem = (w: string) =>
  w
    .toLowerCase()
    .replace(/(ing|ed|es|s)$/, '')
    .replace(/(.)\1$/, '$1');

export function words(text: string): string[] {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => w.length >= 4 && !STOP.has(w.toLowerCase()))
    .map(stem);
}

// The share of a line's words that its facts contain (1 for a line with no
// words that count)
export function support(text: string, sources: string[]): number {
  const own = words(text);
  if (!own.length) return 1;
  const known = new Set(sources.flatMap(words));
  return own.filter((w) => known.has(w)).length / own.length;
}

// Whether a text names a company as whole words: "AI" is not in "maintained"
const namesWord = (text: string, name: string) =>
  new RegExp(
    `(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`,
    'u',
  ).test(text);

// The company a role section names, as a word to look for in a fact
const companyKey = (company: string) => company.trim().toLowerCase();

export function checkResume(
  resume: TailoredResume,
  facts: Fact[],
  mustHave: string[][],
): ResumeReport {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const text = (ids: number[]) =>
    ids.flatMap((id) => {
      const fact = byId.get(id);
      return fact
        ? [fact.about ? `${fact.text} ${fact.about}` : fact.text]
        : [];
    });
  const lines: LineCheck[] = [
    {
      where: 'summary',
      text: resume.summary.text,
      factIds: resume.summary.fact_ids,
      support: support(resume.summary.text, text(resume.summary.fact_ids)),
    },
  ];
  const misplaced: ResumeReport['misplaced'] = [];
  const companies = resume.experience
    .map((r) => companyKey(r.company))
    .filter((c) => c.length >= 2);
  resume.experience.forEach((role, r) => {
    const own = companyKey(role.company);
    role.bullets.forEach((b, i) => {
      const where = `${role.company || role.title} · bullet ${i + 1}`;
      // A bullet may use its role's own fact (dates, scope) too
      lines.push({
        where,
        text: b.text,
        factIds: b.fact_ids,
        support: support(b.text, text([...b.fact_ids, role.role_fact_id])),
      });
      const cited = text(b.fact_ids).map((t) => t.toLowerCase());
      const names = (c: string) => cited.some((t) => namesWord(t, c));
      const others = companies.filter(
        (c, k) => k !== r && c !== own && names(c),
      );
      if (others.length && !(own && names(own))) {
        misplaced.push({ where, text: b.text, names: others.join(', ') });
      }
    });
  });

  const skills = new Set(
    resume.skill_groups.flatMap((g) => g.skills.map((s) => s.toLowerCase())),
  );
  const met = mustHave.filter((g) =>
    g.some((s) => skills.has(s.toLowerCase())),
  ).length;

  const cited = new Set([
    ...resume.summary.fact_ids,
    ...resume.experience.flatMap((e) => e.bullets.flatMap((b) => b.fact_ids)),
  ]);
  // What the model chooses from: education is added by code, as written
  const nonRole = facts.filter(
    (f) => f.kind === 'project' || f.kind === 'achievement',
  );

  return {
    lines: lines.length,
    weak: lines.filter(
      (l) => l.support < (l.where === 'summary' ? WEAK_SUMMARY : WEAK),
    ),
    misplaced,
    mustHaves: { met, of: mustHave.length },
    factsUsed: {
      used: nonRole.filter((f) => cited.has(f.id)).length,
      of: nonRole.length,
    },
  };
}

export type VersionSummary = {
  promptVersion: string;
  jobs: number;
  refused: number;
  retried: number;
  lines: number;
  weak: number;
  misplaced: number;
  mustHaveRate: number | null;
  factsUsedRate: number | null;
  costUsd: number;
};

// One prompt version over all jobs: refused answers, retries, and the line
// checks added up
export function summarize(
  promptVersion: string,
  results: (
    | { report: ResumeReport; attempts: number; costUsd: number }
    | { refused: string; costUsd: number }
  )[],
): VersionSummary {
  const ok = results.flatMap((r) => ('report' in r ? [r] : []));
  const sum = (f: (r: (typeof ok)[number]) => number) =>
    ok.reduce((s, r) => s + f(r), 0);
  const rate = (met: number, of: number) => (of ? met / of : null);
  return {
    promptVersion,
    jobs: results.length,
    refused: results.length - ok.length,
    retried: ok.filter((r) => r.attempts > 1).length,
    lines: sum((r) => r.report.lines),
    weak: sum((r) => r.report.weak.length),
    misplaced: sum((r) => r.report.misplaced.length),
    mustHaveRate: rate(
      sum((r) => r.report.mustHaves.met),
      sum((r) => r.report.mustHaves.of),
    ),
    factsUsedRate: rate(
      sum((r) => r.report.factsUsed.used),
      sum((r) => r.report.factsUsed.of),
    ),
    costUsd: results.reduce((s, r) => s + r.costUsd, 0),
  };
}
