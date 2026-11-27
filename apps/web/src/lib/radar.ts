import { api } from '@/lib/api'

// Same shape as the API: RadarRunView in apps/api/src/radar/radar.repository.ts.
// One run of the daily radar over every watched source; dates as ISO strings.
export type RadarRun = {
  id: number
  trigger: 'schedule' | 'catch_up' | 'manual'
  status: 'running' | 'succeeded' | 'partial' | 'failed'
  startedAt: string
  finishedAt: string | null
  sourcesTotal: number
  // Sources done so far, failed or not: the progress while it runs
  sourcesDone: number
  sourcesFailed: number
  newCount: number
  closedCount: number
}

// GET /api/radar/latest: the newest run (null before the first) and when the
// schedule runs next (null when it is off)
export type RadarLatest = { run: RadarRun | null; nextAt: string | null }

export const radarKey = ['radar'] as const

export const fetchRadarLatest = () => api<RadarLatest>('/radar/latest')
// 202 with the new run; 409 radar_busy while another one is going
export const startRadarRun = () => api<RadarRun>('/radar/runs', { method: 'POST' })
