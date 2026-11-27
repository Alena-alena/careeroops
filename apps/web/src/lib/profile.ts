import { api } from '@/lib/api'

// Same shapes as the API: ProfileView in apps/api/src/profile/profile.repository.ts
export type FactKind = 'role' | 'project' | 'achievement' | 'education' | 'certification' | 'language'
export type SkillLevel = 'strong' | 'some' | 'learning'
export type WorkMode = 'remote' | 'hybrid' | 'office'

export type Fact = { id?: number; kind: FactKind; text: string; skills: string[] }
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
