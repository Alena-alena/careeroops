import { api } from '@/lib/api'

// Same shapes as the API: SourceView in apps/api/src/sources/sources.repository.ts,
// CheckResult and BatchItem in sources.service.ts, RunView in runs.repository.ts.
// Dates arrive as ISO strings.
export type Provider =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'himalayas'
  | 'personio'
  | 'teamtailor'
  | 'workable'
  | 'remotive'
  | 'jobicy'
  | 'remoteok'
  | 'arbeitnow'
  | 'weworkremotely'
  | 'lever_eu'
  | 'workable_search'
  | 'careers_page'
  | 'djinni'

export type Run = {
  id: number
  status: 'running' | 'succeeded' | 'failed'
  startedAt: string
  finishedAt: string | null
  newCount: number
  updatedCount: number
  unchangedCount: number
  closedCount: number
  error: string | null
}

export type Source = {
  id: number
  provider: Provider
  boardId: string
  paused: boolean
  createdAt: string
  company: { id: number; name: string }
  openJobs: number
  // Open jobs first seen in the last 7 days
  newJobs: number
  // Deleting the source keeps markedJobs and removes the rest of totalJobs
  totalJobs: number
  markedJobs: number
  // Days with a failed sync since the last successful one; 0 while it works
  failingDays: number
  lastRun: Run | null
}

// A line that was a company's name or site, not a board link: how its board
// was found, and the board's own link, which is what gets added
type FoundBy = { foundBy?: 'name' | 'page'; boardUrl?: string }

export type BatchItem = { link: string } & (
  | ({ status: 'found'; provider: Provider; boardId: string; companyName: string; jobCount: number } & FoundBy)
  | ({ status: 'duplicate'; provider: Provider; boardId: string; sourceId: number } & FoundBy)
  | { status: 'not_found'; provider: Provider; boardId: string }
  | { status: 'unavailable'; provider: Provider; boardId: string }
  // A known aggregator with no adapter yet: the check put it on my wishlist
  // A job site: on the wishlist, or (supported) to add as a search
  | { status: 'aggregator'; name: string; supported?: boolean; retired?: string }
  | { status: 'unsupported'; provider: Provider | null; boardId: string | null }
  | { status: 'repeat'; sameAs: number }
)

// The API checks this many links per request, while the page waits
export const BATCH_MAX = 50

export const PROVIDER_NAME: Record<Provider, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  himalayas: 'Himalayas',
  personio: 'Personio',
  teamtailor: 'Teamtailor',
  workable: 'Workable',
  remotive: 'Remotive',
  jobicy: 'Jobicy',
  remoteok: 'Remote OK',
  arbeitnow: 'Arbeitnow',
  weworkremotely: 'We Work Remotely',
  lever_eu: 'Lever (EU)',
  workable_search: 'Workable',
  careers_page: 'Careers page',
  djinni: 'Djinni',
}

// Aggregators: a source is a saved search, its jobs come from many companies,
// and their terms ask to name them as the source
export const AGGREGATORS: ReadonlySet<Provider> = new Set([
  'himalayas',
  'remotive',
  'jobicy',
  'remoteok',
  'arbeitnow',
  'weworkremotely',
  'workable_search',
  'djinni',
])

// The search an aggregator source keeps, for people: "typescript · PL · Senior"
export function searchLabel(boardId: string): string {
  return [...new URLSearchParams(boardId)]
    .filter(([key]) => key !== 'remote')
    .map(([key, v]) => (key === 'category' ? categoryName(v) : v.replaceAll(',', ', ')))
    .join(' · ')
}

// We Work Remotely's categories the form offers, by their feed's slug
export const WWR_CATEGORIES: [slug: string, name: string][] = [
  ['remote-front-end-programming-jobs', 'Front-end'],
  ['remote-full-stack-programming-jobs', 'Full-stack'],
  ['remote-back-end-programming-jobs', 'Back-end'],
  ['remote-devops-sysadmin-jobs', 'DevOps'],
  ['remote-design-jobs', 'Design'],
]
const categoryName = (slug: string) =>
  WWR_CATEGORIES.find(([s]) => s === slug)?.[1] ?? (slug === 'software-dev' ? 'Software development' : slug)

// A saved search in words: "frontend", and where: "Poland · Senior"
const COUNTRY_NAMES: Record<string, string> = { PL: 'Poland', DE: 'Germany', NL: 'Netherlands', ES: 'Spain', PT: 'Portugal', UA: 'Ukraine' }
export function searchWords(boardId: string): string {
  const p = new URLSearchParams(boardId)
  const words =
    p.get('q') ?? p.get('search') ?? p.get('tag') ?? p.get('query') ?? p.get('all_keywords') ?? p.get('primary_keyword')
  return `“${words?.replaceAll(',', ', ') ?? 'any job'}”`
}
// Every job site's search is remote by nature but Arbeitnow's, which is
// remote only when its search says so
export function searchWhere(boardId: string, provider?: Provider): string {
  const p = new URLSearchParams(boardId)
  // Djinni's: who may apply, the years asked for, remote only if it says so
  if (provider === 'djinni') {
    return [
      p.get('region') === 'eu' ? 'open to the EU' : 'any country',
      p.get('exp_level') ? `${p.get('exp_level')!.replaceAll(',', ', ')} experience` : null,
      p.get('employment')?.split(',').includes('remote') ? 'remote' : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const remote = provider === 'arbeitnow' ? p.get('remote') === 'true' : p.get('remote') !== 'false'
  const country = p.get('country')
  const category = p.get('category')
  return [
    country ? (COUNTRY_NAMES[country.toUpperCase()] ?? country) : (p.get('geo') ?? p.get('location') ?? 'any country'),
    category ? categoryName(category) : null,
    p.get('seniority')?.replaceAll(',', ', ') ?? null,
    remote ? 'remote' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

// How the Sources table names the board: the board ID, or the search
export const boardLabel = (s: Pick<Source, 'provider' | 'boardId'>) =>
  AGGREGATORS.has(s.provider) ? searchLabel(s.boardId) : s.boardId

export const sourcesKey = ['sources'] as const

export const fetchSources = () => api<Source[]>('/sources')
export const checkLinks = (links: string[]) =>
  api<BatchItem[]>('/sources/check-batch', { method: 'POST', body: { links } })
// Added only: it is read at the next radar run, or when I press Read them
// now on the Sources page, never on its own
export const addSource = (link: string) => api<Source>('/sources', { method: 'POST', body: { link } })
export const setPaused = (id: number, paused: boolean) =>
  api<Source>(`/sources/${id}`, { method: 'PATCH', body: { paused } })
export const deleteSource = (id: number) =>
  api<{ deletedJobs: number; keptJobs: number }>(`/sources/${id}`, { method: 'DELETE' })
export const syncSource = (id: number) => api<Run>(`/sources/${id}/sync`, { method: 'POST' })

// Longer lists are checked on the server in the background, up to this many
export const BACKGROUND_MAX = 1000

// A background list check (apps/api/src/sources/import-batches.repository.ts)
export type ImportBatch = {
  id: number
  status: 'running' | 'done'
  total: number
  done: number
  createdAt: string
  finishedAt: string | null
}

// GET /api/sources/import-batches/latest: the list, its links, counts per
// result so far, and every line's result once it is done
export type ImportLatest =
  | { batch: null }
  | {
      batch: ImportBatch
      links: string[]
      counts: Partial<Record<BatchItem['status'], number>>
      items: BatchItem[] | null
    }

export const importKey = ['sources', 'import'] as const

export const startImport = (links: string[]) =>
  api<ImportBatch>('/sources/import-batches', { method: 'POST', body: { links } })
export const fetchImport = () => api<ImportLatest>('/sources/import-batches/latest')
export const closeImport = (id: number) => api<void>(`/sources/import-batches/${id}`, { method: 'DELETE' })

// The aggregator catalog (apps/api/src/sources/aggregators.controller.ts)
export type AggregatorCatalog = {
  supported: string[]
  known: { name: string; host: string; note: string; wished: boolean }[]
  requests: { name: string; why: string | null; createdAt: string }[]
}

export const catalogKey = ['aggregators'] as const

export const fetchCatalog = () => api<AggregatorCatalog>('/aggregators')
export const wishAggregator = (name: string) =>
  api<void>('/aggregators/wishes', { method: 'POST', body: { name } })
export const requestAggregator = (name: string, why: string) =>
  api<void>('/aggregators/requests', { method: 'POST', body: why ? { name, why } : { name } })

// Lines a check couldn't add (GET /api/sources/misses): SourceMiss in
// apps/api/src/sources/misses.repository.ts
export type SourceMiss = {
  id: number
  input: string
  status: 'not_found' | 'unsupported' | 'unavailable' | 'aggregator'
  provider: Provider | null
  boardId: string | null
  detail: string | null
  times: number
  firstSeenAt: string
  lastCheckedAt: string
  // Open jobs of a company by this name that a job-site search brings in
  viaSearches: number
  // That company's name as the job-site search writes it
  viaName: string | null
}

export const missesKey = ['source-misses'] as const
export const fetchMisses = () => api<SourceMiss[]>('/sources/misses')
export const deleteMiss = (id: number) => api<void>(`/sources/misses/${id}`, { method: 'DELETE' })

