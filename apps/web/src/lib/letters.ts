import { api } from '@/lib/api'
import type { FitEstimate } from '@/lib/jobs'

// Same shapes as the API: apps/api/src/letter/letter-content.ts and
// letters.repository.ts. Each text carries the ids of the profile facts it
// comes from.
export type GroundedText = { text: string; factIds: number[] }
// A version holds the texts written or edited in it: either or both
export type LetterContent = {
  coverLetter?: GroundedText
  experienceSummary?: GroundedText
}
export type LetterPart = 'cover_letter' | 'experience_summary'

export type Letter = {
  id: number
  jobId: number
  version: number
  source: 'ai' | 'edit'
  basedOnId: number | null
  profileVersion: number
  // My profile changed since this version was made
  stale: boolean
  model: string | null
  promptVersion: string | null
  createdAt: string
  content: LetterContent
}

export const lettersKey = (jobId: number) => ['letters', jobId] as const

export const fetchLetters = (jobId: number) =>
  api<{ running: boolean; versions: Letter[] }>(`/jobs/${jobId}/letters`)
// What writing the texts would cost (no model call), and writing them now
export const estimateLetter = (jobId: number, parts: LetterPart[]) =>
  api<FitEstimate>(`/jobs/${jobId}/letters/write?dryRun=true`, { method: 'POST', body: { parts } })
export const writeLetter = (jobId: number, parts: LetterPart[]) =>
  api<Letter>(`/jobs/${jobId}/letters/write`, { method: 'POST', body: { parts } })
// My edit, saved as the next version
export const saveLetterEdit = (jobId: number, basedOnId: number, content: LetterContent) =>
  api<Letter>(`/jobs/${jobId}/letters`, { method: 'POST', body: { basedOnId, content } })
