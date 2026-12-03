import { useQuery } from '@tanstack/react-query'
import { CircleAlert, Loader2, RotateCw, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { useRadar } from '@/hooks/use-radar'
import { ApiError } from '@/lib/api'
import { daysAgo, nextRunAt, syncedAt } from '@/lib/format'
import { failedIn, radarProblem, type RadarRun } from '@/lib/radar'
import { AGGREGATORS, fetchSources, PROVIDER_NAME, searchLabel, sourcesKey, type Source } from '@/lib/sources'
import { BTN_PLAIN, BTN_SM } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The prototype's .banner: info while the radar runs, warn when some sources
// failed, bad when the whole run failed. Nothing after a run that went well.
const BANNER = 'flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2 rounded-lg px-4 py-[11px] text-sm'
const TEXT = 'flex min-w-0 flex-[1_1_300px] flex-col gap-0.5'

type Where = 'feed' | 'sources'

export function RadarBanner({ where }: { where: Where }) {
  const { latest, start, startError } = useRadar({ refreshOnEnd: true })
  // Shared with the page's own query: names the sources that failed
  const sources = useQuery({ queryKey: sourcesKey, queryFn: fetchSources })
  const run = latest?.run
  if (!run || run.status === 'succeeded') return null

  if (run.status === 'running') {
    const pct = run.sourcesTotal ? Math.round((run.sourcesDone / run.sourcesTotal) * 100) : 0
    return (
      // The live region is the headline only: the counter changes on every
      // poll, and a screen reader would read each change out
      <div className={cn(BANNER, 'bg-accent')}>
        <div className={TEXT}>
          <span>
            <Loader2 className="inline size-[13px] animate-spin align-[-2px]" aria-hidden />{' '}
            <b role="status" className="font-semibold">
              Radar is checking sources
            </b>
            {run.sourcesTotal > 0 && ` · ${run.sourcesDone} of ${run.sourcesTotal} done`}
          </span>
          {run.sourcesTotal > 0 && (
            // The prototype's .progress
            <div aria-hidden className="mt-1 h-1.5 max-w-[340px] overflow-hidden rounded-full bg-muted">
              <i className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
      </div>
    )
  }

  // The banner's one action, filled in the banner's colour so it stands out
  const retry = (tone: 'bad' | 'warn') => (
    <Button
      disabled={start.isPending}
      onClick={() => start.mutate()}
      className={cn(
        'text-background',
        tone === 'bad' ? 'border-bad bg-bad hover:bg-bad/90' : 'border-warn bg-warn hover:bg-warn/90',
      )}
    >
      {start.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCw aria-hidden />}
      Retry now
    </Button>
  )
  const error = startError && (
    <span role="alert" className="text-bad">
      {startError instanceof ApiError ? startError.message : 'Could not reach the API'}
    </span>
  )

  const problem = radarProblem(run, sources.data)
  if (!problem) return null

  if (problem === 'partial') {
    const failed = failedIn(run, sources.data)
    return (
      <div role="status" className={cn(BANNER, 'border-l-4 border-warn bg-warn-bg')}>
        <div className={TEXT}>
          <b className="flex items-center gap-1.5 font-semibold text-warn">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {run.sourcesFailed} of {run.sourcesTotal} sources failed to sync
          </b>
          <span>{partialText(failed)}</span>
          {error}
        </div>
        <div className="flex gap-2">
          {/* The failing ones alone, to retry just them */}
          <Link to="/sources?failing=1" className={cn(BTN_SM, BTN_PLAIN, 'no-underline')}>
            Show failed
          </Link>
          {retry('warn')}
        </div>
      </div>
    )
  }

  const today = daysAgo(run.startedAt) === 'today'
  return (
    <div role="alert" className={cn(BANNER, 'border-l-4 border-bad bg-bad-bg')}>
      <div className={TEXT}>
        <b className="flex items-center gap-1.5 text-[15px] font-semibold text-bad">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {today ? 'Today’s radar run failed' : `The radar run of ${syncedAt(run.startedAt)} failed`}
        </b>
        <span>
          {failedText(run)}
          {where === 'feed' && ' You’re seeing jobs from the last sync that worked.'}
          {latest.nextAt && ` The next run is ${nextRunAt(latest.nextAt)}.`}
        </span>
        {error}
      </div>
      {retry('bad')}
    </div>
  )
}

// A company by its name; a job-site search by the site and the search
// ("Himalayas search “typescript · PL · Senior”"), since one site may have
// several
const sourceName = (s: Source) =>
  AGGREGATORS.has(s.provider) ? `${PROVIDER_NAME[s.provider]} search “${searchLabel(s.boardId)}”` : s.company.name

// The prototype's "Brightline Systems: Greenhouse answered 404. Its jobs stay
// as they were until a sync succeeds."
function partialText(failed: Source[]): string {
  if (failed.length === 1) {
    const [s] = failed
    return `${sourceName(s)}: ${s.lastRun?.error ?? 'the board did not answer'}. Its jobs stay as they were until a sync succeeds; the radar tries again on its next run.`
  }
  const names = failed.map(sourceName)
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
  return `${list ? `${list}. ` : ''}Their jobs stay as they were until a sync succeeds.`
}

// Why the whole run failed, from its counts
function failedText(run: RadarRun): string {
  if (run.sourcesTotal > 0 && run.sourcesDone < run.sourcesTotal) {
    return `It stopped after ${run.sourcesDone} of ${run.sourcesTotal} sources: the API was stopped or restarted.`
  }
  if (run.sourcesTotal > 0) return 'No source answered.'
  return 'The radar could not read the list of sources.'
}
