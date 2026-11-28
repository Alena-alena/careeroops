import { api } from '@/lib/api'
import type { Provider } from '@/lib/sources'

// Same shapes as the API: apps/api/src/jobs/feed.repository.ts. Dates
// arrive as ISO strings.
export type ApplicationStatus = 'interested' | 'not_interested' | 'applied' | 'interview'

export type Application = {
  status: ApplicationStatus | null
  note: string | null
  appliedAt: string | null
  // The CV I sent, null when I didn't say
  cvId: number | null
  updatedAt: string
}

export type SkillLevel = 'strong' | 'some' | 'learning'
export type LocationFit = 'fits' | 'unclear' | 'no'

// How a job fits my profile, counted by code without AI
// (apps/api/src/matching/score.ts)
export type Match = {
  // 0–100: skills 70, location 15, work format 15
  score: number
  // Null while my profile names no countries
  location: LocationFit | null
  workMode: 'remote' | 'hybrid' | 'office' | null
  // The skills the posting names, in its order, with my level (null: I lack it)
  skills: { name: string; level: SkillLevel | null }[]
  // The target role the title matches
  role: string | null
  // The rule that set the job aside, if one did
  filteredBy: 'location' | 'role' | null
}

export type JobListItem = {
  id: number
  title: string
  company: { id: number; name: string }
  locationRaw: string | null
  applyUrl: string
  postedAt: string | null
  firstSeenAt: string
  closedAt: string | null
  isNew: boolean
  application: Application | null
  // Where it came from ("via Greenhouse"); null once the source is deleted
  provider: Provider | null
  // Null until the profile is first saved; missing from an API older than
  // the fit score
  match?: Match | null
}

export type JobDetail = JobListItem & {
  descriptionText: string | null
  lastSeenAt: string
  source: { id: number; provider: Provider; boardId: string } | null
  // Aggregator copies of this job, hidden from the feed: "Also on Himalayas"
  copies: { provider: Provider; applyUrl: string }[]
  // This job is itself such a copy: the job the feed shows instead
  duplicateOfId: number | null
  // The posting as I applied to it, when it has changed since
  appliedVersion: {
    savedAt: string
    changedAt: string | null
    title: string
    locationRaw: string | null
    descriptionText: string | null
    applyUrl: string
  } | null
}

export type FeedPage = { items: JobListItem[]; nextCursor: string | null }

export type Posted = '1d' | '7d' | '30d'

export type Facets = {
  companies: { id: number; name: string; count: number }[]
  statuses: { value: ApplicationStatus | 'none'; count: number }[]
  posted: Record<Posted, number>
  // All 0 while my profile names no countries. Optional: an API older than
  // the fit score (not restarted after a pull) leaves it out, and the
  // filter bar must not crash on that
  locations?: Record<LocationFit, number>
  new: number
  matching: number
  all: number
}

// The prototype's order and wording
export const STATUSES: [ApplicationStatus, string][] = [
  ['interested', 'Interested'],
  ['not_interested', 'Not interested'],
  ['applied', 'Applied'],
  ['interview', 'Interview'],
]

export const LOCATIONS: [LocationFit, string][] = [
  ['fits', 'Fits my countries'],
  ['unclear', 'Unclear'],
  ['no', 'Doesn’t fit'],
]

export type Sort = 'new' | 'fit'

export const POSTED: [Posted, string][] = [
  ['1d', 'Last 24 hours'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
]

// Every query of a job lives under ['jobs']: one invalidate refreshes the
// feed pages, the facets and the job page after a status change or a sync
export const jobsKey = ['jobs'] as const

// The query string the API reads, built by the caller from the filters
export const fetchFeed = (params: URLSearchParams, cursor: string | null) => {
  const query = new URLSearchParams(params)
  if (cursor) query.set('cursor', cursor)
  return api<FeedPage>(`/jobs?${query}`)
}
export const fetchFacets = (params: URLSearchParams) => api<Facets>(`/jobs/facets?${params}`)
export const fetchJob = (id: number) => api<JobDetail>(`/jobs/${id}`)
export const saveApplication = (
  id: number,
  body: { status: ApplicationStatus | null; note: string | null; cvId?: number | null },
) =>
  api<{ application: Application | null }>(`/jobs/${id}/application`, { method: 'PUT', body })

// The aggregator a job came through, which its terms ask us to name next to
// the link: from the source (on the job page), or from the link itself (the
// feed has no source, and a kept job may have lost it)
export function aggregatorOf(job: {
  applyUrl: string
  provider?: Provider | null
  source?: JobDetail['source']
}): string | null {
  if (job.provider === 'himalayas' || job.source?.provider === 'himalayas') return 'Himalayas'
  try {
    return new URL(job.applyUrl).hostname === 'himalayas.app' ? 'Himalayas' : null
  } catch {
    return null
  }
}
