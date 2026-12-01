import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Building2, Loader2 } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { PageTitle } from '@/components/page-title'
import { RadarBanner } from '@/components/radar-banner'
import { AddSources } from '@/components/sources/add-sources'
import { MissesCard } from '@/components/sources/misses-card'
import { Aggregators } from '@/components/sources/aggregators'
import { SourcesTable } from '@/components/sources/sources-table'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRadar } from '@/hooks/use-radar'
import { duration, nextRunAt, syncedAt } from '@/lib/format'
import { radarProblem, runTone, syncNewSources, type RadarLatest } from '@/lib/radar'
import { fetchImport, fetchSources, importKey, sourcesKey, type Source } from '@/lib/sources'
import { CARD } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The background list whose results were shown already, in this browser
const SEEN_IMPORT = 'seen-import-batch'
function seenImport(id: number): boolean {
  try {
    return localStorage.getItem(SEEN_IMPORT) === String(id)
  } catch {
    return false
  }
}
function markImportSeen(id: number) {
  try {
    localStorage.setItem(SEEN_IMPORT, String(id))
  } catch {
    // Private mode: it opens again next time, as before
  }
}

// Added in the last half hour and not read yet: its first sync is on its
// way. An older unread one is left to the radar, not polled for forever
const freshUnread = (s: Source) => !s.paused && !s.lastRun && Date.now() - new Date(s.createdAt).getTime() < 30 * 60_000

export function SourcesPage() {
  const radar = useRadar()
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: sourcesKey,
    queryFn: fetchSources,
    // While the radar or a single sync runs, poll so each row turns into its
    // result as soon as that source is done
    // Sources not read yet are being read in the background right after
    // they were added: polled too, until each has its first sync
    refetchInterval: (query) =>
      radar.running || query.state.data?.some((s) => s.lastRun?.status === 'running' || freshUnread(s)) ? 3_000 : false,
  })
  // Sources added before the first sync started on adding (or while the
  // API was down) are read when the page opens
  const unread = data?.some((s) => !s.paused && !s.lastRun) ?? false
  useEffect(() => {
    if (unread) void syncNewSources().catch(() => undefined)
  }, [unread])
  const [addOpen, setAddOpen] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  // Opening lands in the links box; closing returns to the button
  const focusLinks = () => requestAnimationFrame(() => document.getElementById('links')?.focus())
  const watched = data?.filter((s) => !s.paused) ?? []
  // With no sources, adding is the only thing to do here, so the card opens.
  // It is set in state, not derived: the card stays open (with its results)
  // once the first source is added and the list is no longer empty.
  const empty = data?.length === 0
  if (empty && !addOpen) setAddOpen(true)
  // A long list checked in the background: the card opens to show it while
  // it runs, and once when its results are new. Results already seen don't
  // reopen it on every visit; they wait inside Add sources
  const imports = useQuery({ queryKey: importKey, queryFn: fetchImport })
  const [importShown, setImportShown] = useState(false)
  const batch = imports.data?.batch
  if (batch && !importShown) {
    setImportShown(true)
    if (batch.status === 'running' || !seenImport(batch.id)) {
      setAddOpen(true)
      markImportSeen(batch.id)
    }
  }

  return (
    // The prototype's .main gap and .head
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <PageTitle title="Sources" />
          <p className="text-sm text-muted-foreground">
            {/* No next run means the schedule is off (INGEST_CRON=off) */}
            {radar.latest && !radar.latest.nextAt
              ? 'Company job boards and job-site searches the radar checks when you press Sync all now.'
              : 'Company job boards and job-site searches the radar checks every day.'}
            {radar.latest && <span className={runTone(radarProblem(radar.latest.run, data))}> {runLine(radar.latest)}</span>}
          </p>
        </div>
        {!empty && (
          <div className="flex shrink-0 gap-2.5">
            {/* The prototype turns this into a filled "Close"; that read as a
                different button. It stays "+ Add sources": the card closes by
                its own ×, and pressing this while it is open takes you to the
                links box */}
            <Button
              ref={addButton}
              variant="outline"
              onClick={() => {
                setAddOpen(true)
                focusLinks()
              }}
            >
              + Add sources
            </Button>
            <Button
              disabled={!data || watched.length === 0 || radar.running}
              onClick={() => radar.start.mutate()}
            >
              <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Syncing…</>, 'Sync all now']}>
                {radar.running && <Loader2 className="animate-spin" aria-hidden />}
                {radar.running ? 'Syncing…' : 'Sync all now'}
              </StableLabel>
            </Button>
          </div>
        )}
      </div>

      {data && !empty && <RadarBanner where="sources" />}

      {addOpen && (
        <AddSources
          onClose={
            empty
              ? undefined
              : () => {
                  setAddOpen(false)
                  addButton.current?.focus()
                }
          }
        />
      )}

      {isPending ? (
        <div className={cn(CARD, 'gap-3')} aria-label="Loading sources">
          {[95, 90, 92, 88].map((w) => (
            <Skeleton key={w} className="h-5" style={{ width: `${w}%` }} />
          ))}
        </div>
      ) : isError ? (
        <div role="alert" className={STATE}>
          <b className="font-heading text-base text-bad">Could not load the sources</b>
          <p>The API did not answer.</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : empty ? (
        <section className={CARD}>
          <EmptyState icon={Building2} title="No sources on the radar">
            Add five to ten company job boards you would really apply to, or a search on a job site below.
          </EmptyState>
        </section>
      ) : (
        <SourcesTable sources={data} syncingAll={radar.running} />
      )}

      {/* The prototype's Aggregators card, under the table */}
      {data && <Aggregators sources={data} />}
      <MissesCard />
    </div>
  )
}

// The prototype's "Last run: today 07:00 · 2 min 9 s · 6 new jobs · 1 source
// failed", and when the schedule runs next
function runLine({ run, nextAt }: RadarLatest): string {
  const next = nextAt ? ` Next: ${nextRunAt(nextAt)}.` : ''
  if (!run) return `The radar hasn’t run yet.${next}`
  if (run.status === 'running') return `Running now · started ${syncedAt(run.startedAt)}`
  const parts = [`Last run: ${syncedAt(run.startedAt)}`]
  if (run.finishedAt) parts.push(duration(run.startedAt, run.finishedAt))
  if (run.status === 'failed') parts.push('failed')
  else parts.push(`${run.newCount} new ${run.newCount === 1 ? 'job' : 'jobs'}`)
  if (run.status === 'partial') parts.push(`${run.sourcesFailed} ${run.sourcesFailed === 1 ? 'source' : 'sources'} failed`)
  return `${parts.join(' · ')}.${next}`
}

// The prototype's .card.state
const STATE = cn(CARD, 'items-center px-5 py-11 text-center text-muted-foreground [&_p]:max-w-[52ch]')
