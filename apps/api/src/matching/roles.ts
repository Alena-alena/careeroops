// Whether a job's title is one of my target roles, by words (no AI). The
// role's words must stand together in the title ("Senior Frontend Engineer
// II"), or its qualifier must be a part of the title of its own, set off by a
// comma or a dash ("Software Engineer, Front-end"). Words in brackets don't
// count, and level words are left out of both: the role's level is the
// profile's own field. A bag of words would be looser and wrong: "Product
// Security Engineer" is not a Product Engineer.
// Only words that say the level and nothing else. Lead, head, staff and
// principal stay: "Tech Lead" and "Head of Product" mean little without them.
const LEVEL_WORDS = new Set([
  'junior',
  'jr',
  'mid',
  'middle',
  'senior',
  'sr',
  'i',
  'ii',
  'iii',
  'iv',
  'intern',
  'graduate',
  'entry',
  'level',
]);
const FILLER = new Set([
  'a',
  'an',
  'the',
  'of',
  'and',
  'or',
  'for',
  'in',
  'at',
  'to',
  'with',
  'm',
  'f',
  'd',
  'w',
  'x',
]);

// One word for the ways a title writes the same thing. A frontend
// framework or language in place of "Frontend" is a frontend role: "Senior
// Angular Developer" was set aside as none of my roles next to my "Senior
// Frontend Engineer" (1 Dec 2026). React Native is mobile, so it is one
// word of its own before this map applies
const SAME = new Map([
  ['developer', 'engineer'],
  ['dev', 'engineer'],
  ['programmer', 'engineer'],
  ['swe', 'engineer'],
  ['angular', 'frontend'],
  ['angularjs', 'frontend'],
  ['react', 'frontend'],
  ['reactjs', 'frontend'],
  ['vue', 'frontend'],
  ['vuejs', 'frontend'],
  ['javascript', 'frontend'],
  ['typescript', 'frontend'],
  ['ui', 'frontend'],
  ['web', 'frontend'],
]);

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    // "front-end", "front end" and "frontend" are one word
    .replace(/\b(front|back|full)[\s-]+(end|stack)\b/g, '$1$2')
    // "Vue.js" is "vuejs"; "React Native" is mobile, not React
    .replace(/\b(\w+)\.js\b/g, '$1js')
    .replace(/\breact[\s-]+native\b/g, 'reactnative')
    // A remark in brackets: "(ex-founder or ex-product engineer)"
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');

const words = (text: string): string[] =>
  text
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((w) => w && !LEVEL_WORDS.has(w) && !FILLER.has(w))
    .map((w) => SAME.get(w) ?? w);

// The title's words, and its parts between commas, dashes and bars
export function titleParts(title: string): {
  all: string[];
  parts: string[][];
} {
  const text = fold(title);
  return {
    all: words(text),
    parts: text
      .split(/\s[-–—|]\s|[,:;/|]/)
      .map(words)
      .filter((p) => p.length),
  };
}

const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((w, i) => w === b[i]);

function contains(list: string[], run: string[]): boolean {
  for (let i = 0; i + run.length <= list.length; i++) {
    if (same(list.slice(i, i + run.length), run)) return true;
  }
  return false;
}

function matches(
  title: ReturnType<typeof titleParts>,
  role: string[],
): boolean {
  if (!role.length) return true;
  if (contains(title.all, role)) return true;
  // "Frontend Engineer" in "Software Engineer, Frontend": the last word (the
  // job) is in the title and the rest is a part of its own
  const [head, qualifier] = [role[role.length - 1], role.slice(0, -1)];
  return (
    qualifier.length > 0 &&
    title.all.includes(head) &&
    title.parts.some((part) => same(part, qualifier))
  );
}

// The first of my roles the title matches, or null for none. Undefined
// when I have no target roles: then no title is off target.
export function matchRole(
  title: string,
  roles: string[],
): string | null | undefined {
  if (!roles.length) return undefined;
  const parts = titleParts(title);
  return roles.find((role) => matches(parts, words(fold(role)))) ?? null;
}
