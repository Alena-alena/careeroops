import { api, ApiError } from '@/lib/api'
import type { FactKind, Profile, SkillLevel } from '@/lib/profile'

// Same shapes as the API: apps/api/src/profile/suggestions.repository.ts and
// the draft items in apps/api/src/ai/extraction.ts
export type DraftFact = { kind: FactKind; text: string; skills: string[] }
export type DraftSkill = { name: string; level: SkillLevel; evidence: string }
export type DraftRole = { title: string; level: string; reason: string }

export type Suggestion =
  | ({ kind: 'fact'; data: DraftFact } & SuggestionMeta)
  | ({ kind: 'skill'; data: DraftSkill } & SuggestionMeta)
  | ({ kind: 'role'; data: DraftRole } & SuggestionMeta)

type SuggestionMeta = {
  id: number
  status: 'pending' | 'accepted' | 'rejected'
  // The CV it came from; null once that CV is deleted
  cv: { id: number; filename: string } | null
  createdAt: string
}

export type CvEstimate = {
  // An upper estimate: the call usually costs less
  estimatedCostUsd: number
  pages: number
  spentThisMonthUsd: number
  budgetUsd: number
}

export type AnalyseResult = {
  added: Suggestion[]
  inProfile: number
  suggestedBefore: number
  costUsd: number
  spentThisMonthUsd: number
  budgetUsd: number
}

export const suggestionsKey = ['profile', 'suggestions'] as const

export const fetchSuggestions = () => api<Suggestion[]>('/profile/suggestions')
export const estimateCv = (id: number) => api<CvEstimate>(`/profile/cvs/${id}/analyse?dryRun=true`, { method: 'POST' })
export const analyseCv = (id: number) => api<AnalyseResult>(`/profile/cvs/${id}/analyse`, { method: 'POST' })
export const acceptSuggestion = (id: number, data?: Suggestion['data']) =>
  api<{ suggestion: Suggestion; profile: Profile }>(`/profile/suggestions/${id}/accept`, {
    method: 'POST',
    body: data === undefined ? {} : { data },
  })
export const rejectSuggestion = (id: number) =>
  api<Suggestion>(`/profile/suggestions/${id}/reject`, { method: 'POST' })
// Off the list without a verdict: a later CV read may suggest it again
export const deleteSuggestion = (id: number) =>
  api<void>(`/profile/suggestions/${id}`, { method: 'DELETE' })
// Every pending suggestion of one kind
export const deleteSuggestions = (kind: Suggestion['kind']) =>
  api<{ removed: number }>(`/profile/suggestions?kind=${kind}`, { method: 'DELETE' })

// "$0.0013", "$0.04", "$5": small amounts keep their first digits
export function usd(n: number): string {
  if (n === 0) return '$0'
  if (n >= 1) return `$${n.toFixed(2).replace(/\.00$/, '')}`
  if (n >= 0.01) return `$${n.toFixed(2)}`
  return `$${n.toPrecision(2)}`
}

// What went wrong with reading a CV, in words for the person who asked
export function analyseError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Could not reach the API. Nothing was spent.'
  switch (err.code) {
    case 'cv_unreadable':
      return {
        CV_NO_TEXT: 'This PDF has almost no text: it looks like a scan. Export the CV from your editor as a PDF with text.',
        CV_ENCRYPTED: 'This PDF is password-protected. Save a copy without the password and upload it.',
        CV_TOO_LONG: 'This PDF has more than 15 pages. A CV that long is probably not the right file.',
      }[err.reason ?? ''] ?? 'This PDF could not be read. Export it again and upload the new file.'
    case 'budget_exceeded':
      return `${err.message}. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.`
    case 'ai_not_configured':
      return 'AI is off: set AI_INTERNAL_TOKEN in .env, and AI_PROVIDER=openai for a real model.'
    case 'ai_unavailable':
      return 'The AI service is not running. Start it with pnpm dev:ai and try again.'
    case 'ai_timeout':
      return 'The AI service took too long. Try again in a minute.'
    case 'cv_file_missing':
      return err.message
    default:
      return `The model could not read it this time (${err.message}). Try again.`
  }
}
