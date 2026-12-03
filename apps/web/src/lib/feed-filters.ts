import type { ApplicationStatus, FitVerdict, Level, LocationFit, PayFilter, Posted, RoleFamily, Sort, WorkMode } from '@/lib/jobs'

// What the feed shows. Kept in the page URL (shareable, survives reload, the
// Back button undoes a filter) and remembered in localStorage (opening the
// feed from the sidebar brings the last filters back).
export type ClosedFilter = 'hide' | 'include' | 'only'
export const CLOSED_FILTERS: [ClosedFilter, string][] = [
  ['hide', 'Hide'],
  ['include', 'Include'],
  ['only', 'Only closed'],
]

// "Few applicants", as the API counts it (FEW_APPLICANTS in
// apps/api/src/jobs/feed.ts)
export const FEW_APPLICANTS = 30

export type FeedFilters = {
  q: string
  company: number[]
  // The jobs one source brought in (Sources → a source)
  source: number | null
  status: ApplicationStatus | 'none' | null
  posted: Posted | null
  // Only jobs the last sync of their source brought in
  fresh: boolean
  // Only jobs few people applied to (Djinni says how many)
  few: boolean
  // Closed jobs: hidden (the default), shown with the open ones, or alone
  closed: ClosedFilter
  // Jobs I marked Not interested stay hidden unless I turn this off
  hideSkipped: boolean
  // So do jobs a rule set aside: outside my countries, none of my roles
  hideSetAside: boolean
  // The location label against my countries
  location: LocationFit | null
  // From the model's reading (M6)
  role: RoleFamily[]
  level: Level[]
  workMode: WorkMode | null
  pay: PayFilter | null
  // The latest AI verdict (M7); Worth applying is ready + stretch
  fit: (FitVerdict | 'none')[]
  // Not a filter: Reset all keeps it
  sort: Sort
}

export const BLANK: FeedFilters = {
  q: '',
  company: [],
  source: null,
  status: null,
  posted: null,
  fresh: false,
  few: false,
  closed: 'hide',
  hideSkipped: true,
  hideSetAside: true,
  location: null,
  role: [],
  level: [],
  workMode: null,
  pay: null,
  fit: [],
  sort: 'new',
}

const STATUS_VALUES = ['interested', 'not_interested', 'applied', 'interview', 'none'] as const
const POSTED_VALUES = ['1d', '7d', '30d'] as const
const LOCATION_VALUES = ['fits', 'unclear', 'no'] as const
const ROLE_VALUES = [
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
] as const
const LEVEL_VALUES = ['junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'unstated'] as const
const MODE_VALUES = ['remote', 'hybrid', 'office'] as const
const PAY_VALUES = ['stated', 'not_below'] as const
const FIT_VALUES = ['ready', 'stretch', 'not_yet', 'none'] as const

// The page URL: short names, only what differs from BLANK
export function toSearch(f: FeedFilters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set('q', f.q.trim())
  for (const id of f.company) p.append('company', String(id))
  if (f.source) p.set('source', String(f.source))
  if (f.status) p.set('status', f.status)
  if (f.posted) p.set('posted', f.posted)
  if (f.fresh) p.set('new', '1')
  if (f.few) p.set('few', '1')
  if (f.closed !== 'hide') p.set('closed', f.closed)
  if (!f.hideSkipped) p.set('skipped', 'show')
  if (!f.hideSetAside) p.set('aside', 'show')
  if (f.location) p.set('location', f.location)
  for (const r of f.role) p.append('role', r)
  for (const l of f.level) p.append('level', l)
  if (f.workMode) p.set('mode', f.workMode)
  if (f.pay) p.set('pay', f.pay)
  for (const v of f.fit) p.append('fit', v)
  if (f.sort === 'fit') p.set('sort', 'fit')
  return p
}

// Anything unknown in a pasted or old URL is dropped, never sent on
export function fromSearch(p: URLSearchParams): FeedFilters {
  const pick = <T extends string>(values: readonly T[], v: string | null) => (values.includes(v as T) ? (v as T) : null)
  return {
    q: p.get('q') ?? '',
    company: p
      .getAll('company')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0),
    source: Number.isInteger(Number(p.get('source'))) && Number(p.get('source')) > 0 ? Number(p.get('source')) : null,
    status: pick(STATUS_VALUES, p.get('status')),
    posted: pick(POSTED_VALUES, p.get('posted')),
    fresh: p.get('new') === '1',
    few: p.get('few') === '1',
    // '1' is the older link for include
    closed: p.get('closed') === 'only' ? 'only' : p.get('closed') === 'include' || p.get('closed') === '1' ? 'include' : 'hide',
    hideSkipped: p.get('skipped') !== 'show',
    hideSetAside: p.get('aside') !== 'show',
    location: pick(LOCATION_VALUES, p.get('location')),
    role: [...new Set(p.getAll('role'))].filter((v): v is RoleFamily => ROLE_VALUES.includes(v as RoleFamily)),
    level: [...new Set(p.getAll('level'))].filter((v): v is Level => LEVEL_VALUES.includes(v as Level)),
    workMode: pick(MODE_VALUES, p.get('mode')),
    pay: pick(PAY_VALUES, p.get('pay')),
    fit: [...new Set(p.getAll('fit'))].filter((v): v is FitVerdict | 'none' =>
      FIT_VALUES.includes(v as FitVerdict | 'none'),
    ),
    sort: p.get('sort') === 'fit' ? 'fit' : 'new',
  }
}

// The API's own parameter names (apps/api/src/jobs/feed.ts)
export function toApiParams(f: FeedFilters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set('q', f.q.trim())
  for (const id of f.company) p.append('companyId', String(id))
  if (f.source) p.set('sourceId', String(f.source))
  if (f.status) p.set('status', f.status)
  if (f.posted) p.set('posted', f.posted)
  if (f.fresh) p.set('new', 'true')
  if (f.few) p.set('fewApplicants', 'true')
  if (f.closed !== 'hide') p.set('closed', f.closed)
  if (f.hideSkipped) p.set('notInterested', 'hide')
  if (f.hideSetAside) p.set('setAside', 'hide')
  if (f.location) p.set('location', f.location)
  for (const r of f.role) p.append('role', r)
  for (const l of f.level) p.append('level', l)
  if (f.workMode) p.set('workMode', f.workMode)
  if (f.pay) p.set('pay', f.pay)
  for (const v of f.fit) p.append('fit', v)
  // The facets ignore it
  if (f.sort === 'fit') p.set('sort', 'fit')
  return p
}

// How many filters differ from the defaults: the "Reset all" link shows then
export function activeCount(f: FeedFilters): number {
  return (
    (f.q.trim() ? 1 : 0) +
    f.company.length +
    (f.source ? 1 : 0) +
    (f.status ? 1 : 0) +
    (f.posted ? 1 : 0) +
    (f.fresh ? 1 : 0) +
    (f.few ? 1 : 0) +
    (f.closed !== 'hide' ? 1 : 0) +
    (f.hideSkipped ? 0 : 1) +
    (f.hideSetAside ? 0 : 1) +
    (f.location ? 1 : 0) +
    f.role.length +
    f.level.length +
    (f.workMode ? 1 : 0) +
    (f.pay ? 1 : 0) +
    f.fit.length
  )
}

const STORAGE_KEY = 'feed-filters'

// "Worth applying": exactly Ready and Stretch, the prototype's quick filter
export const isWorthApplying = (f: FeedFilters) =>
  f.fit.length === 2 && f.fit.includes('ready') && f.fit.includes('stretch')

// localStorage can throw (private mode, blocked storage): then the filters
// simply aren't remembered
export function rememberFilters(search: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, search)
  } catch {
    // not remembered
  }
}

export function rememberedFilters(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}
