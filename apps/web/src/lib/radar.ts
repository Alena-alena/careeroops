import { api } from '@/lib/api'
import type { Source } from '@/lib/sources'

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
// Sources just added: the API reads them now, in the background, instead
// of at the next scheduled run
export const syncNewSources = () => api<{ started: boolean }>('/radar/new', { method: 'POST' })

// What the latest run left to report: some sources failed, or the whole
// run. Nothing once every source that failed has synced since (or was
// deleted): the banner and the menu's mark go together.
export function radarProblem(run: RadarRun | null | undefined, sources: Source[] | undefined): 'partial' | 'failed' | null {
  if (!run || (run.status !== 'partial' && run.status !== 'failed')) return null
  const dealtWith = sources !== undefined && failedIn(run, sources).length === 0
  if (run.status === 'partial') return dealtWith ? null : 'partial'
  // A run cut short (the API stopped) is still a failed run, whatever its
  // sources did since
  const allFailed = run.sourcesTotal > 0 && run.sourcesDone === run.sourcesTotal
  return allFailed && dealtWith ? null : 'failed'
}

// The sources this run could not sync: their newest attempt failed after it
// started. A source deleted since is just not named.
export function failedIn(run: RadarRun, sources: Source[] | undefined): Source[] {
  return (sources ?? []).filter((s) => s.lastRun?.status === 'failed' && s.lastRun.startedAt >= run.startedAt)
}

// The colour of a page's "last run" line, the same on Feed and Sources:
// red when the run failed, amber when some sources did, otherwise none
export const runTone = (problem: ReturnType<typeof radarProblem>) =>
  problem === 'failed' ? 'font-medium text-bad' : problem === 'partial' ? 'font-medium text-warn' : ''
