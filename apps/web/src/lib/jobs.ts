import { api } from '@/lib/api'
import { AGGREGATORS, PROVIDER_NAME, type Provider } from '@/lib/sources'

// Same shapes as the API: apps/api/src/jobs/feed.repository.ts. Dates
// arrive as ISO strings.
export type ApplicationStatus = 'interested' | 'not_interested' | 'applied' | 'interview'

export type Application = {
  status: ApplicationStatus | null
  note: string | null
  appliedAt: string | null
  // The CV I sent, null when I didn't say
  cvId: number | null
  // Or the resume version tailored to this job that I sent (S2)
  resumeId: number | null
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
  // From the model's reading (M6); missing from an older API
  salary?: SalaryView | null
  // Even the top of the pay is below my minimum for the matched role; null
  // when the pay, its exchange rate or my minimum is unknown
  belowMin?: boolean | null
  // Counted with the model's reading
  readByAi?: boolean
}

export type PayPeriod = 'year' | 'month' | 'day' | 'hour'

// The pay as the posting writes it, per year in its own currency, and per
// year in mine at the latest ECB rate (null: no rate for its currency)
export type SalaryView = {
  min: number | null
  max: number | null
  currency: string
  period: PayPeriod
  yearlyMin: number | null
  yearlyMax: number | null
  inMyCurrency: { min: number | null; max: number | null; currency: string; rateDate: string | null } | null
}

export type RoleFamily =
  | 'frontend'
  | 'backend'
  | 'fullstack'
  | 'mobile'
  | 'ai'
  | 'data'
  | 'devops'
  | 'architect'
  | 'solutions'
  | 'design'
  | 'management'
  | 'other_tech'
  | 'non_tech'
export type Level = 'junior' | 'mid' | 'senior' | 'staff' | 'principal' | 'lead' | 'unstated'
export type WorkMode = 'remote' | 'hybrid' | 'office'
export type PayFilter = 'stated' | 'not_below'

// What the model read out of a posting (apps/api/src/ai/extraction.ts)
export type Reading = {
  data: {
    role_family: RoleFamily
    level: Level[]
    work_mode: WorkMode | 'unstated'
    allowed_countries: string[]
    allowed_regions: string[]
    salary: { min: number | null; max: number | null; currency: string; period: PayPeriod } | null
    // Each group: alternatives, any of which will do
    must_have: string[][]
    nice_to_have: string[][]
    summary: string
  }
  model: string
  promptVersion: string
  extractedAt: string
  // My level of each skill it names, as written there, when I have it:
  // matched by the API through the skill dictionary ("Postgres" finds my
  // PostgreSQL). Optional: an older API leaves it out
  myLevels?: Record<string, SkillLevel>
}

// The model's verdict on how my profile fits a job (M7)
export type FitVerdict = 'ready' | 'stretch' | 'not_yet'

// The latest assessment as the card shows it (FitSummary in
// apps/api/src/jobs/feed.repository.ts)
export type FitSummary = {
  // The assessment's id; missing from an older API
  id?: number
  verdict: FitVerdict
  summary: string
  coverage: number | null
  // Met and listed must-haves, the level included
  mustMet: number
  mustTotal: number
  // The first missing must-have, else the first partial one
  mainGap: string | null
  // My profile or the job changed since it was made
  stale: boolean
  // My own verdict when I disagreed; missing from an older API
  myVerdict?: FitVerdict | null
  // I rated it, agreeing or not; missing from an older API
  rated?: boolean
}

// One requirement of the job as the model judged it, with the ids of my
// facts that show it (apps/api/src/ai/extraction.ts)
export type Requirement = {
  requirement: string
  importance: 'must' | 'nice'
  status: 'met' | 'partial' | 'missing'
  fact_ids: number[]
  note: string
}

export type StoredAssessment = {
  id: number
  verdict: FitVerdict
  summary: string
  coverage: number | null
  requirements: Requirement[]
  model: string
  promptVersion: string
  profileVersion: number
  contentHash: string
  createdAt: string
  // What I said about it; missing from an older API
  feedback?: Feedback | null
}

export type Feedback = {
  agree: boolean
  myVerdict: FitVerdict | null
  comment: string | null
  updatedAt: string
}

export type FeedbackInput =
  | { agree: true; comment: string | null }
  | { agree: false; myVerdict: 'ready' | 'not_yet'; comment: string | null }

// Where a job's assessment stands, for the "How you fit" block (FitView in
// apps/api/src/ai/fit.service.ts)
export type AssessmentState =
  | { status: 'unavailable'; reason: 'not_extracted' | 'no_facts' }
  | { status: 'none' }
  | { status: 'running' }
  | { status: 'error'; error: string; assessment: StoredAssessment | null }
  | { status: 'ready'; assessment: StoredAssessment }
  | { status: 'stale'; assessment: StoredAssessment; because: ('profile' | 'job')[] }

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
  // How many people applied, where the site says (Djinni); missing from an
  // older API
  applicants?: number | null
  // Null until the profile is first saved; missing from an API older than
  // the fit score
  match?: Match | null
  // The AI verdict (M7): null until the job is assessed, missing from an
  // older API
  fit?: FitSummary | null
}

export type JobDetail = JobListItem & {
  descriptionText: string | null
  lastSeenAt: string
  source: { id: number; provider: Provider; boardId: string } | null
  // Aggregator copies of this job, hidden from the feed: "Also on Himalayas"
  copies: { provider: Provider; applyUrl: string }[]
  // This job is itself such a copy: the job the feed shows instead
  duplicateOfId: number | null
  // What the model read out of the current posting; null until it is read,
  // missing from an older API
  reading?: Reading | null
  // Where the AI assessment stands; missing from an older API
  assessment?: AssessmentState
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
  // From the model's reading (M6); optional for the same reason
  roles?: Record<RoleFamily, number>
  levels?: Record<Level, number>
  workModes?: Record<WorkMode, number>
  pay?: { stated: number; notBelow: number }
  // Jobs the model has read, under the other filters
  read?: number
  // Jobs by the latest AI verdict; none: not assessed (M7)
  fit?: Record<FitVerdict | 'none', number>
  new: number
  // Jobs few people applied to; missing from an older API
  few?: number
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

export const ROLE_FAMILIES: [RoleFamily, string][] = [
  ['frontend', 'Frontend'],
  ['backend', 'Backend'],
  ['fullstack', 'Full-stack'],
  ['mobile', 'Mobile'],
  ['ai', 'AI / ML'],
  ['data', 'Data'],
  ['devops', 'DevOps / Platform'],
  ['architect', 'Architect'],
  ['solutions', 'Solutions / Sales eng.'],
  ['design', 'Design'],
  ['management', 'Management'],
  ['other_tech', 'Other tech'],
  ['non_tech', 'Not tech'],
]

export const LEVEL_NAMES: [Level, string][] = [
  ['junior', 'Junior'],
  ['mid', 'Mid'],
  ['senior', 'Senior'],
  ['staff', 'Staff'],
  ['principal', 'Principal'],
  ['lead', 'Lead'],
  ['unstated', 'Not stated'],
]

export const WORK_MODE_NAMES: [WorkMode, string][] = [
  ['remote', 'Remote'],
  ['hybrid', 'Hybrid'],
  ['office', 'Office'],
]

export const PAY_FILTERS: [PayFilter, string][] = [
  ['stated', 'Pay stated'],
  ['not_below', 'Not below my minimum'],
]

export type Sort = 'new' | 'fit'

export const VERDICTS: [FitVerdict | 'none', string][] = [
  ['ready', 'Ready'],
  ['stretch', 'Stretch'],
  ['not_yet', 'Not yet'],
  ['none', 'Not assessed'],
]

// What each verdict means, for its tooltip (the prototype's V_HELP)
export const VERDICT_HELP: Record<FitVerdict, string> = {
  ready: 'The core of the role is covered and the level fits. Apply now.',
  stretch: 'Most of the core is covered; a must-have or two are missing or partial. Worth applying; prepare to talk about the gaps.',
  not_yet: 'The core of the role is missing. Better as a learning goal than an application.',
}

export type FitEstimate = { estimatedCostUsd: number; spentThisMonthUsd: number; budgetUsd: number }
export type FitResult = { assessmentId: number | null; costUsd: number }

// What assessing a job would cost (no model call), and assessing it now
export const estimateFit = (id: number) => api<FitEstimate>(`/jobs/${id}/assess?dryRun=true`, { method: 'POST' })
export const assessFit = (id: number) => api<FitResult>(`/jobs/${id}/assess`, { method: 'POST' })
export const saveFeedback = (assessmentId: number, body: FeedbackInput) =>
  api<Feedback>(`/assessments/${assessmentId}/feedback`, { method: 'PUT', body })
export const deleteFeedback = (assessmentId: number) =>
  api<void>(`/assessments/${assessmentId}/feedback`, { method: 'DELETE' })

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
  body: { status: ApplicationStatus | null; note: string | null; cvId?: number | null; resumeId?: number | null },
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
  const provider = [job.provider, job.source?.provider].find((p) => p && AGGREGATORS.has(p))
  if (provider) return PROVIDER_NAME[provider]
  try {
    const host = new URL(job.applyUrl).hostname.toLowerCase().replace(/^www\./, '')
    return SITE_HOSTS.find(([h]) => host === h || host.startsWith(h))?.[1] ?? null
  } catch {
    return null
  }
}

// An aggregator's job pages, by host ("arbeitnow." covers .com and .fr)
const SITE_HOSTS: [host: string, name: string][] = [
  ['himalayas.app', 'Himalayas'],
  ['remotive.com', 'Remotive'],
  ['jobicy.com', 'Jobicy'],
  ['remoteok.com', 'Remote OK'],
  ['arbeitnow.', 'Arbeitnow'],
  ['weworkremotely.com', 'We Work Remotely'],
  ['jobs.workable.com', 'Workable'],
  ['djinni.co', 'Djinni'],
]
