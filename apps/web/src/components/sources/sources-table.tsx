import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ApiError } from '@/lib/api'
import { PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { AGGREGATORS, boardLabel, deleteSource, PROVIDER_NAME, searchWhere, searchWords, setPaused, sourcesKey, syncSource, type Run, type Source } from '@/lib/sources'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the API')

// A source that keeps failing has probably moved to another job system
const FAILING_HINT_DAYS = 3

type LastRunProps = { run: Run | null; syncing: boolean; failingDays: number; aggregator: boolean }

function LastRun({ run, syncing, failingDays, aggregator }: LastRunProps) {
  if (syncing || run?.status === 'running') {
    return (
      <Badge variant="secondary">
        <Loader2 className="animate-spin" aria-hidden /> Syncing
      </Badge>
    )
  }
  if (!run) {
    return (
      <>
        <span className="text-faint">Never synced</span>
        <div className="text-xs text-faint">Press Sync to read the board</div>
      </>
    )
  }
  const at = when.format(new Date(run.startedAt))
  if (run.status === 'failed' && failingDays >= FAILING_HINT_DAYS) {
    return (
      <>
        {/* Short enough for the column; the tooltip has the whole story */}
        <Badge variant="bad" title={`Failed ${failingDays} days in a row: ${run.error ?? 'no answer'}`}>
          Failing {failingDays} days
        </Badge>
        {/* A company that keeps failing has moved; a search that keeps
            failing has usually grown past what the radar reads */}
        {aggregator ? (
          <div className="truncate text-xs text-faint" title="The search may match too many jobs now: add a narrower one.">
            Too wide? Narrow the search.
          </div>
        ) : (
          <div className="truncate text-xs text-faint" title="Moved to another system? Paste its new careers link above.">
            Moved? Add its new link.
          </div>
        )}
      </>
    )
  }
  if (run.status === 'failed') {
    return (
      <>
        {/* "Failed · 27 Nov, 12:41" did not fit the column: the time moves
            to the second line, before the reason */}
        <Badge variant="bad">Failed</Badge>
        <div className="truncate text-xs text-faint" title={run.error ?? undefined}>
          {run.error ? `${at} · ${run.error}` : at}
        </div>
      </>
    )
  }
  const changes = [
    run.newCount && `${run.newCount} new`,
    run.updatedCount && `${run.updatedCount} updated`,
    run.closedCount && `${run.closedCount} closed`,
  ].filter(Boolean)
  return (
    <>
      <span>{at}</span>
      <div className="text-xs text-faint">{changes.length ? changes.join(' · ') : 'No changes'}</div>
    </>
  )
}

// A column header with an ⓘ that explains it, as in the prototype. A button,
// so keyboard users reach the tip too.
function HeadTip({ tip, children }: { tip: string; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="cursor-help font-[inherit] tracking-[inherit] uppercase">
          {children} <span aria-hidden>ⓘ</span>
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{tip}</TooltipContent>
    </Tooltip>
  )
}

const jobsText = (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`

// The prototype's wording, with the numbers delete() will act on
function deleteQuestion(source: Source): string {
  const kept = source.markedJobs
  const removed = source.totalJobs - kept
  const fate =
    source.totalJobs === 0
      ? 'It has no jobs yet.'
      : kept === 0
        ? `Its ${jobsText(removed)} ${removed === 1 ? 'is' : 'are'} removed.`
        : `${jobsText(kept)} you marked or wrote notes on ${kept === 1 ? 'stays' : 'stay'} in the feed; ` +
          (removed === 0 ? 'nothing else is removed.' : `the other ${removed} ${removed === 1 ? 'is' : 'are'} removed.`)
  return `The radar stops checking it. ${fate} This can’t be undone; to stop checking without losing jobs, pause it instead.`
}

type RowProps = {
  source: Source
  confirming: boolean
  setConfirming: (on: boolean) => void
  // The radar is running: a sync by hand would only meet its 409
  syncingAll: boolean
}

function SourceRow({ source, confirming, setConfirming, syncingAll }: RowProps) {
  const queryClient = useQueryClient()
  const name = source.company.name
  const refresh = () => queryClient.invalidateQueries({ queryKey: sourcesKey })

  // The PATCH answers with the updated source: put it in the cache, no refetch
  const pause = useMutation({
    mutationFn: (paused: boolean) => setPaused(source.id, paused),
    onSuccess: (updated) =>
      queryClient.setQueryData<Source[]>(sourcesKey, (list) => list?.map((s) => (s.id === updated.id ? updated : s))),
  })
  // A failed sync is recorded as a run too, so refresh either way: the row
  // then shows the new last run, failed or not
  const sync = useMutation({ mutationFn: () => syncSource(source.id), onSettled: refresh })
  // The confirmation already said what happens, so success just removes the
  // row. A 404 means another tab deleted it: refreshing removes it too.
  const remove = useMutation({ mutationFn: () => deleteSource(source.id), onSettled: refresh })
  // Only the latest action's error is shown: an old 409 from Sync must not
  // linger under the buttons after a pause that worked
  const [last, setLast] = useState<'pause' | 'sync' | 'remove' | null>(null)

  const error = last ? { pause, sync, remove }[last].error : null

  return (
    <>
      <TableRow>
        <TableCell className="truncate font-medium" title={name}>
          {name}
          {/* The prototype's Type column, folded in: the table has no room for
              a column, and a company board is the default, so only an
              aggregator gets a pill */}
          {AGGREGATORS.has(source.provider) && (
            <div>
              <span className={cn(PILL, 'bg-accent px-2 py-0 text-[11px] text-primary')}>Aggregator</span>
            </div>
          )}
        </TableCell>
        <TableCell className="truncate" title={boardLabel(source)}>
          {AGGREGATORS.has(source.provider) ? (
            // A saved search reads as words, not as a board ID
            <>
              <span className="text-muted-foreground">Search: {searchWords(source.boardId)}</span>
              <div className="truncate text-xs text-faint">{searchWhere(source.boardId)}</div>
            </>
          ) : (
            <>
              <span className="text-muted-foreground">{PROVIDER_NAME[source.provider]}</span>
              <div className="truncate font-mono text-xs text-faint">{boardLabel(source)}</div>
            </>
          )}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {source.openJobs}
          <div
            className={source.newJobs ? 'text-xs text-ok' : 'text-xs text-faint'}
            title="Of the open jobs, first seen in the last 7 days"
          >
            {source.newJobs} new
          </div>
        </TableCell>
        {/* Always two lines high, whatever the state, so a row never changes height */}
        <TableCell className="h-14 truncate pl-6">
          {source.paused ? (
            <>
              <Badge variant="secondary">Paused</Badge>
              <div className="text-xs text-faint">
                {source.lastRun ? `last synced ${when.format(new Date(source.lastRun.startedAt))}` : 'never synced'}
              </div>
            </>
          ) : (
            <LastRun
              run={source.lastRun}
              syncing={sync.isPending}
              failingDays={source.failingDays}
              aggregator={AGGREGATORS.has(source.provider)}
            />
          )}
        </TableCell>
        <TableCell>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={!source.paused}
              disabled={pause.isPending}
              onCheckedChange={(on) => {
                setLast('pause')
                pause.mutate(!on)
              }}
              aria-label={`Watch ${name}`}
            />
            {source.paused ? 'Paused' : 'On'}
          </label>
        </TableCell>
        <TableCell className={ACTIONS}>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={source.paused || sync.isPending || syncingAll || source.lastRun?.status === 'running'}
              onClick={() => {
                setLast('sync')
                sync.mutate()
              }}
              aria-label={`Sync ${name} now`}
            >
              {/* Stays "Sync" while it runs: Last sync already says Syncing, and
                  a longer label would push Delete out of its column */}
              Sync
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirming(true)} aria-label={`Delete ${name}`}>
              Delete
            </Button>
          </div>
          {error && last !== 'remove' && (
            <div role="alert" className="mt-1 text-xs whitespace-normal text-bad">
              {errorText(error)}
            </div>
          )}
        </TableCell>
      </TableRow>
      {confirming && (
        <TableRow className="bg-bad-bg hover:bg-bad-bg">
          <TableCell colSpan={6} className="whitespace-normal">
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm">
                <b>Delete {name}?</b> {deleteQuestion(source)}
                {remove.isError && (
                  <span role="alert" className="block text-bad">
                    {errorText(remove.error)}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 gap-1.5">
                {/* Focus lands on the safe choice, so a keyboard user hears the question */}
                <Button
                  size="sm"
                  variant="outline"
                  autoFocus
                  onClick={() => setConfirming(false)}
                  disabled={remove.isPending}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="border-bad bg-bad text-background hover:bg-bad/85"
                  onClick={() => {
                    setLast('remove')
                    remove.mutate()
                  }}
                  disabled={remove.isPending}
                >
                  {remove.isPending && <Loader2 className="animate-spin" aria-hidden />}
                  Delete source
                </Button>
              </span>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

// The actions column: pinned to the right edge while the table scrolls
// sideways (its own background hides the cells passing under it), and padded
// on the right like a card, so Delete doesn't sit on the table's border
const ACTIONS = 'sticky right-0 bg-card pr-5'

type TableProps = { sources: Source[]; syncingAll: boolean }

export function SourcesTable({ sources, syncingAll }: TableProps) {
  // One delete confirmation at a time, as in the prototype: opening another
  // closes the first
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  return (
    // overflow-hidden clips the rows' hover background to the rounded corners
    <div className="overflow-hidden rounded-lg border bg-card">
      {/* table-fixed: columns take the widths below, not their content's, so
          pausing a source ("Paused", a longer last-sync line) moves nothing.
          Each width is its content's: Source fits a usual company name (a
          long one is cut, its title has it), Last sync its longest line ("3
          new · 1 updated · 2 closed"), Watching the switch and "Paused".
          Board takes the rest: a search's label ("typescript · PL · Senior")
          is the longest text here. Below min-w the table scrolls in its own
          box, as the prototype's does, and the actions column stays pinned
          on the right, so Sync and Delete are always in view. At min-w Board
          is still 140px, and at the app's 1024px viewport with the sidebar
          open the pinned column leaves the Watching switch uncovered. */}
      <Table className="min-w-[800px] table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[120px]">Source</TableHead>
            <TableHead>
              <HeadTip tip="Where the radar reads jobs: a company's board on its hiring system (Greenhouse, Lever…), or a saved search on an aggregator: its keywords, country and seniority.">
                Board or search
              </HeadTip>
            </TableHead>
            <TableHead className="w-[96px] text-right">
              <HeadTip tip="Jobs on this board right now, as of its last sync. “New”: how many of them were first seen in the last 7 days.">
                Open jobs
              </HeadTip>
            </TableHead>
            {/* pl-6: room between the right-aligned numbers and this column */}
            <TableHead className="w-[200px] pl-6">
              <HeadTip tip="When the radar last read this board, and what that read changed: jobs it saw for the first time (new), changed or closed.">
                Last sync
              </HeadTip>
            </TableHead>
            <TableHead className="w-[104px]">
              <HeadTip tip="Turn off to pause: the radar skips the source and its jobs stay in the feed as they were. A source that fails 3 days in a row gets a hint; it is never paused automatically.">
                Watching
              </HeadTip>
            </TableHead>
            <TableHead className={cn(ACTIONS, 'w-[148px] bg-muted')}>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sources.map((source) => (
            <SourceRow
              key={source.id}
              source={source}
              confirming={confirmingId === source.id}
              setConfirming={(on) => setConfirmingId(on ? source.id : null)}
              syncingAll={syncingAll}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
