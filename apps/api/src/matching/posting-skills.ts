import { SKILL_DICTIONARY, skillKey } from '../profile/skills.js';

// The skills a posting names, found by the dictionary (no AI): the baseline
// the AI assessment will be measured against (decision 006). It knows only
// the dictionary's skills and my own; that blind spot is on purpose.

// Spellings too common as plain words to count in running text ("next
// steps", "a fast-paced nest", "performance reviews"). The skill is still
// found by its other spellings: Next.js, NestJS.
const NOT_IN_TEXT = new Set(
  [
    'Next',
    'Nest',
    'Node',
    'Py',
    'TS',
    'Shell',
    'Testing',
    'Performance',
    'Security',
    'Architecture',
    'Documentation',
    'Coaching',
    'Interviewing',
    'Recruiting',
    'Hiring',
    'Integrations',
    'Leadership',
    'Mentoring',
    'Agile',
    'Spring',
    'Express',
    'Customer facing',
    'Product sense',
  ].map(skillKey),
);

// Spellings that are skills only as written, in their capitals: "Go", not
// "go"; "Rust", not "rust"; "REST", not "rest"
const AS_WRITTEN = new Set([
  'Go',
  'Rust',
  'Swift',
  'REST',
  'Java',
  'Ruby',
  'Scala',
  'Vite',
  'Jest',
  'Git',
  'Scrum',
  'Kanban',
]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Between characters that can't continue a skill name: "Go" in "Go, Python"
// but not in "Google"; "C++" and "C#" keep their symbols; "Node.js" ends
// before a full stop
const bounded = (alternatives: string[], flags: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}+#])(${alternatives.join('|')})(?![\\p{L}\\p{N}+#]|\\.[\\p{L}\\p{N}])`,
    flags,
  );

// Compiled once per profile: a refresh scores every job with the same
// skills, so the patterns are built once per refresh, not once per job.
// Two passes over the text: one ignoring case, one for the spellings that
// count only as written.
export function postingSkillFinder(mySkills: string[]) {
  const known = new Set(SKILL_DICTIONARY.map((s) => s.name));
  const anyCase = new Map<string, string>(); // folded spelling → name
  const asWritten = new Map<string, string>(); // spelling → name
  for (const { name, aliases } of SKILL_DICTIONARY) {
    for (const s of [name, ...aliases]) {
      if (NOT_IN_TEXT.has(skillKey(s))) continue;
      if (AS_WRITTEN.has(s)) asWritten.set(s, name);
      else anyCase.set(s.toLowerCase(), name);
    }
  }
  // My skills the dictionary doesn't know are looked for by their name
  for (const name of mySkills) {
    if (!known.has(name)) anyCase.set(name.toLowerCase(), name);
  }
  // Longest first, so "React Native" wins over "React"
  const pattern = (spellings: Iterable<string>, flags: string) => {
    const list = [...spellings].sort((a, b) => b.length - a.length).map(escape);
    return list.length ? bounded(list, flags) : null;
  };
  const passes = [
    { re: pattern(anyCase.keys(), 'giu'), names: anyCase, fold: true },
    { re: pattern(asWritten.keys(), 'gu'), names: asWritten, fold: false },
  ];
  // The names in the order the posting first mentions them, so the card
  // lists what the posting leads with
  return (text: string): string[] => {
    const first = new Map<string, number>();
    for (const { re, names, fold } of passes) {
      if (!re) continue;
      for (const m of text.matchAll(re)) {
        const name = names.get(fold ? m[1].toLowerCase() : m[1]);
        if (name && m.index < (first.get(name) ?? Infinity))
          first.set(name, m.index);
      }
    }
    return [...first].sort((a, b) => a[1] - b[1]).map(([name]) => name);
  };
}
