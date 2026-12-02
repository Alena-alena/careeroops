import { api } from '@/lib/api'
import type { FitVerdict } from '@/lib/jobs'

// GET /api/stats/ai (apps/api/src/stats/stats.service.ts). Dates arrive as
// ISO strings.
export type FieldScores = {
  role: number
  level: number
  workMode: number
  whereExact: number
  whereOverlap: number
  skills: { precision: number; recall: number; f1: number }
}

export type AiStats = {
  agreement: {
    rated: number
    agreed: number
    rate: number | null
    reliable: boolean
    minRated: number
    disagreements: {
      assessmentId: number
      jobId: number
      title: string
      company: string
      aiVerdict: FitVerdict
      myVerdict: FitVerdict
      comment: string | null
      promptVersion: string
      at: string
    }[]
    verdicts: Record<FitVerdict, number>
  }
  cost: {
    budgetUsd: number
    spentThisMonthUsd: number
    byTask: {
      task: string
      calls: number
      failed: number
      costUsd: number
      monthCostUsd: number
      // Calls this month
      monthCalls: number
      avgCostUsd: number | null
    }[]
    // This month day by day, newest first (UTC days)
    byDay: {
      day: string
      totalUsd: number
      byTask: { task: string; calls: number; costUsd: number }[]
    }[]
  }
  reading: {
    at: string
    file: string
    model: string | null
    promptVersion: string | null
    postings: number
    costUsd: number | null
    fields: FieldScores
    baseline: FieldScores | null
  } | null
}

export const statsKey = ['stats', 'ai'] as const
export const fetchAiStats = () => api<AiStats>('/stats/ai')

// The goals the prototype set: agreement with my verdicts, and fields read
// as I labelled them
export const AGREEMENT_GOAL = 0.75
export const READING_GOAL = 0.85

// The fields the page shows, in the order a posting is read
export const READING_FIELDS: [label: string, value: (f: FieldScores) => number][] = [
  ['Role family', (f) => f.role],
  ['Level', (f) => f.level],
  ['Work format', (f) => f.workMode],
  ['Allowed countries', (f) => f.whereExact],
  ['Required skills (F1)', (f) => f.skills.f1],
]

// One number for reading: the mean of the fields above
export const readingScore = (f: FieldScores) =>
  READING_FIELDS.reduce((sum, [, value]) => sum + value(f), 0) / READING_FIELDS.length

export const TASK_NAMES: Record<string, string> = {
  assess_fit: 'Assessing fit',
  extract_job: 'Reading postings',
  parse_cv: 'Reading CVs',
  tailor_resume: 'Writing resumes',
  write_letter: 'Writing cover letters',
}
