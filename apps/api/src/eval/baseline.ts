import { placesIn, workModeOf } from '../matching/places.js';
import { postingSkillFinder } from '../matching/posting-skills.js';

// What a posting is about, read by code without AI: the baseline the
// labelled set (eval/jobs.jsonl) measures first, and the model later.
// The same rules the fit score uses (places, the skill dictionary), plus
// title words for the role and the level.

export const ROLES = [
  'frontend',
  'backend',
  'fullstack',
  'mobile',
  'ai',
  'data',
  'devops',
  'architect',
  'solutions',
  'design',
  'management',
  'other_tech',
  'non_tech',
] as const;
export type Role = (typeof ROLES)[number];

export const LEVELS = [
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'lead',
  'unstated',
] as const;
export type Level = (typeof LEVELS)[number];

export type Reading = {
  role: Role;
  // One level, or a range a title gives ("mid|senior")
  level: Level | `${Level}|${Level}`;
  workMode: 'remote' | 'hybrid' | 'office' | 'unstated';
  // Every country the posting allows, regions expanded
  where: string[];
  mustHave: string[];
};

export type Posting = {
  title: string;
  location: string | null;
  text: string;
};

const fold = (s: string) =>
  s.toLowerCase().replace(/\b(front|back|full)[\s-]+(end|stack)\b/g, '$1$2');

// First match wins, so the more specific rules come first: "Full-stack AI
// Engineer" is full-stack, "Engineering Manager" is management
const ROLE_RULES: [Role, RegExp][] = [
  [
    'management',
    /\b(engineering manager|head of engineering|vp of engineering|cto|director of engineering)\b/,
  ],
  ['architect', /\b(architect)\b/],
  [
    'solutions',
    /\b(solutions? engineer|forward deployed|sales engineer|customer engineer)\b/,
  ],
  ['fullstack', /\bfullstack\b/],
  // Mobile before frontend: React Native is mobile, not React
  ['mobile', /\b(mobile|ios|android|react native|flutter)\b/],
  ['frontend', /\b(frontend|ui engineer|web developer|react|angular|vue)\b/],
  [
    'backend',
    /\b(backend|golang|go engineer|java|python|node|elixir|ruby|php|scala)\b|(^|[^\w])\.net\b/,
  ],
  ['ai', /\b(ai|ml|machine learning|llm|genai)\b/],
  ['data', /\b(data|analytics|analyst)\b/],
  ['devops', /\b(devops|sre|site reliability|platform|infrastructure|cloud)\b/],
  ['design', /\b(designer|design engineer|ux|ui\/ux)\b/],
  ['other_tech', /\b(engineer|developer|programmer|qa|test)\b/],
];

export function roleOf(title: string): Role {
  const t = fold(title);
  return ROLE_RULES.find(([, re]) => re.test(t))?.[0] ?? 'non_tech';
}

const LEVEL_RULES: [Level, RegExp][] = [
  ['lead', /\b(lead|head|manager|director)\b/],
  ['principal', /\bprincipal\b/],
  ['staff', /\bstaff\b/],
  ['senior', /\b(senior|sr\.?)\b/],
  ['mid', /\b(mid|middle|intermediate|regular)\b/],
  ['junior', /\b(junior|jr\.?|entry|graduate|intern)\b/],
];

export function levelOf(title: string): Level {
  const t = title.toLowerCase();
  return LEVEL_RULES.find(([, re]) => re.test(t))?.[0] ?? 'unstated';
}

// Countries named by a list of countries and regions, regions expanded
export function countriesIn(text: string): string[] {
  return [...new Set(placesIn(text).flatMap((p) => p.countries))].sort();
}

export function baselineReader() {
  const findSkills = postingSkillFinder([]);
  return (p: Posting): Reading => ({
    role: roleOf(p.title),
    level: levelOf(p.title),
    workMode: workModeOf(p.title, p.location) ?? 'unstated',
    where: countriesIn(p.location ?? ''),
    mustHave: findSkills(`${p.title}\n${p.text}`),
  });
}
