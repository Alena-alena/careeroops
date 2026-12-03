import { api } from '@/lib/api'
import type { FitEstimate } from '@/lib/jobs'

// Same shapes as the API: apps/api/src/resume/resume-content.ts and
// resumes.repository.ts. Every line that says something about me carries
// the ids of the profile facts it comes from.
export type GroundedLine = { text: string; factIds: number[] }
export type ResumeRole = {
  roleFactId: number
  title: string
  company: string
  dates: string
  // The project, from my profile as written (absent in older resumes)
  about?: string
  bullets: GroundedLine[]
}
export type SkillGroup = { name: string; skills: string[] }
export type ResumeOther = { kind: 'education' | 'certification' | 'language'; text: string; factId: number }
export type ResumeContent = {
  headline: string
  summary: GroundedLine
  experience: ResumeRole[]
  // "Frontend: TypeScript, Angular…" (absent in resumes made before 2 Dec
  // 2026); skills is every skill in their order
  skillGroups?: SkillGroup[]
  skills: string[]
  // My education, newest first (older resumes: languages too)
  other: ResumeOther[]
  // My languages, only when the job asks for one other than English
  languages?: { text: string; factId: number }[]
  // What the job asks, and the facts the resume shows each with; none: no
  // fact shows it (absent in resumes made before prompt v4)
  coverage?: { requirement: string; factIds: number[] }[]
}

export type ResumeVersion = {
  id: number
  version: number
  source: 'ai' | 'edit'
  basedOnId: number | null
  profileVersion: number
  // My profile changed since this version was made
  stale: boolean
  model: string | null
  promptVersion: string | null
  createdAt: string
}
export type Resume = ResumeVersion & { jobId: number; content: ResumeContent }

export const resumesKey = (jobId: number) => ['resumes', jobId] as const
export const resumeKey = (id: number) => ['resume', id] as const

// email, fullName: the ones this job's resumes show when I picked them;
// null for my defaults
export const fetchResumes = (jobId: number) =>
  api<{ running: boolean; versions: ResumeVersion[]; email: string | null; fullName: string | null }>(
    `/jobs/${jobId}/resumes`,
  )
// Picks the email and/or the name for this job's resumes; null: my default
export const setResumeContact = (jobId: number, pick: { email?: string | null; fullName?: string | null }) =>
  api<void>(`/jobs/${jobId}/resumes/contact`, { method: 'PUT', body: pick })
export const fetchResume = (id: number) => api<Resume>(`/resumes/${id}`)
// What tailoring would cost (no model call), and tailoring now
export const estimateResume = (jobId: number) =>
  api<FitEstimate>(`/jobs/${jobId}/resumes/tailor?dryRun=true`, { method: 'POST' })
export const tailorResume = (jobId: number) => api<Resume>(`/jobs/${jobId}/resumes/tailor`, { method: 'POST' })
// My edit, saved as the next version
export const saveResumeEdit = (jobId: number, basedOnId: number, content: ResumeContent) =>
  api<Resume>(`/jobs/${jobId}/resumes`, { method: 'POST', body: { basedOnId, content } })
// A new version from my profile as it is now, with no model call: titles,
// companies, dates, projects and education from my facts. dropped: lines
// that cited only facts I deleted
export const refreshResume = (jobId: number, basedOnId: number) =>
  api<{ resume: Resume; dropped: number }>(`/jobs/${jobId}/resumes/refresh`, {
    method: 'POST',
    body: { basedOnId },
  })
