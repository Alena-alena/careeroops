import { api } from '@/lib/api'

// Same shapes as the API: ProfileView in apps/api/src/profile/profile.repository.ts
export type FactKind = 'role' | 'project' | 'achievement' | 'education' | 'certification' | 'language'
export type SkillLevel = 'strong' | 'some' | 'learning'
export type WorkMode = 'remote' | 'hybrid' | 'office'

// about: a role's project, printed on every resume as written ('' for
// other kinds)
export type Fact = { id?: number; kind: FactKind; text: string; about: string; skills: string[] }
export type Skill = { name: string; level: SkillLevel }
export type TargetRole = {
  // Set on a saved role; a save replaces roles, so it isn't sent
  id?: number
  title: string
  level: string
  minSalary: number | null
  targetSalary: number | null
  note: string | null
}

export type Profile = {
  // 0 before the first save
  version: number
  updatedAt: string | null
  currency: 'EUR' | 'USD'
  workModes: WorkMode[]
  countries: string[]
  language: string
  facts: Fact[]
  skills: Skill[]
  roles: TargetRole[]
}

export type SkillEntry = { name: string; aliases: string[] }

export const profileKey = ['profile'] as const
export const skillsKey = ['skills'] as const

export const fetchProfile = () => api<Profile>('/profile')
// The whole profile, with the version the page started from: 409
// profile_stale if another save came in between
export const saveProfile = (p: Profile) =>
  api<Profile>('/profile', {
    method: 'PUT',
    body: {
      version: p.version,
      currency: p.currency,
      workModes: p.workModes,
      countries: p.countries,
      language: p.language,
      facts: p.facts,
      skills: p.skills,
      roles: p.roles.map(({ title, level, minSalary, targetSalary, note }) => ({ title, level, minSalary, targetSalary, note })),
    },
  })
export const fetchSkills = () => api<SkillEntry[]>('/skills')

// The prototype's words for each kind and level
export const FACT_KINDS: [FactKind, string, string][] = [
  ['role', 'Role', 'a position with company and dates'],
  ['project', 'Project', 'what you built and your part in it'],
  ['achievement', 'Achievement', 'a result, ideally with a number'],
  ['education', 'Education', 'degree, school, years'],
  ['certification', 'Certification', 'name and year'],
  ['language', 'Language', 'spoken language and level'],
]
export const LEVELS: [SkillLevel, string, string][] = [
  ['strong', 'Strong', 'used at work for years'],
  ['some', 'Some', 'used in a project or two'],
  ['learning', 'Learning', 'studying now'],
]
export const WORK_MODES: [WorkMode, string][] = [
  ['remote', 'Remote'],
  ['hybrid', 'Hybrid'],
  ['office', 'Office'],
]
export const ROLE_LEVELS = ['Junior', 'Mid', 'Mid – Senior', 'Senior', 'Staff+']
export const COUNTRIES = [
  'Poland', 'Germany', 'Netherlands', 'Spain', 'Portugal', 'Czechia', 'Ukraine', 'United Kingdom', 'Ireland',
  'France', 'Italy', 'Austria', 'Switzerland', 'Belgium', 'Sweden', 'Denmark', 'Norway', 'Finland', 'Estonia',
  'Latvia', 'Lithuania', 'Romania', 'Bulgaria', 'Croatia', 'Slovakia', 'Slovenia', 'Hungary', 'Greece', 'Cyprus',
  'Malta', 'Luxembourg', 'United States', 'Canada',
]

// How complete the profile is, for what the fit and the AI assessment read
// from it: each check is one equal step. `missing` names what is left, in
// the order the page shows it.
export type MissingKey = 'role' | 'salary' | 'workMode' | 'country' | 'skills' | 'experience' | 'projects' | 'language'
export type Completeness = { percent: number; missing: { key: MissingKey; label: string }[] }

const COMPLETE_CHECKS: [MissingKey, string, (p: Profile) => boolean][] = [
  ['role', 'A target role', (p) => p.roles.length > 0],
  ['salary', 'A salary for each role', (p) => p.roles.length > 0 && p.roles.every((r) => r.minSalary != null || r.targetSalary != null)],
  ['workMode', 'A work format', (p) => p.workModes.length > 0],
  ['country', 'A country you can work from', (p) => p.countries.length > 0],
  ['skills', 'At least 5 skills', (p) => p.skills.length >= 5],
  ['experience', 'A past role', (p) => p.facts.some((f) => f.kind === 'role')],
  ['projects', '2 projects or achievements', (p) => p.facts.filter((f) => f.kind === 'project' || f.kind === 'achievement').length >= 2],
  ['language', 'A spoken language', (p) => p.facts.some((f) => f.kind === 'language')],
]

export function completeness(p: Profile): Completeness {
  const missing = COMPLETE_CHECKS.filter(([, , done]) => !done(p)).map(([key, label]) => ({ key, label }))
  return { percent: Math.round(((COMPLETE_CHECKS.length - missing.length) / COMPLETE_CHECKS.length) * 100), missing }
}

// Skills worth a second look, as hints, never merged on their own:
// - one that another spells out: "HTML" beside "HTML/CSS", "OAuth" beside
//   "OAuth 2.0" (a combined name or a version); "React" and "React Native"
//   are two skills and are left alone
// - a spoken language among the skills ("Fluent Russian"): it belongs in a
//   Language fact, which resumes and the completeness check read
const LANGUAGE = /\b(english|russian|ukrainian|polish|german|french|spanish|italian|portuguese|dutch|hebrew|chinese|japanese)\b/i
const words = (name: string) => name.toLowerCase().split(/[\s/&,+]+|(?<=\D)\.(?=\D)/).filter(Boolean)
export function skillHints(skills: Pick<Skill, 'name'>[]): { duplicates: [string, string][]; languages: string[] } {
  const duplicates: [string, string][] = []
  for (const a of skills) {
    for (const b of skills) {
      if (a === b) continue
      const combined = /[/&]|\d/.test(b.name)
      const wa = words(a.name)
      const wb = new Set(words(b.name))
      if (combined && wa.length < wb.size && wa.every((w) => wb.has(w))) duplicates.push([a.name, b.name])
    }
  }
  return { duplicates, languages: skills.filter((s) => LANGUAGE.test(s.name)).map((s) => s.name) }
}
