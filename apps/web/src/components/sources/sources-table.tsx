import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, Search, Trash2 } from 'lucide-react'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { CARD, ICON_BTN, INPUT, SEG, SEG_ITEM, SEG_ON } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { AGGREGATORS, boardLabel, deleteSource, PROVIDER_NAME, searchWhere, searchWords, setPaused, sourcesKey, syncSource, type Source } from '@/lib/sources'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the API')

// A source that keeps failing has probably moved to another job system
const FAILING_HINT_DAYS = 3

type StatusProps = { source: Source; syncing: boolean }

// The row's second column, in words: how many jobs are open, then the last
// sync and what it changed (or why it failed). One phrase each, so no
// number has to be explained by a header
function SourceStatus({ source, syncing }: StatusProps) {
  const run = source.lastRun
  const aggregator = AGGREGATORS.has(source.provider)
  const open = (
    <span className="font-semibold text-foreground tabular-nums">
      {source.openJobs} open {source.openJobs === 1 ? 'job' : 'jobs'}
      {source.newJobs > 0 && <span className="font-normal text-ok"> · {source.newJobs} new this week</span>}
    </span>
  )
  let line: React.ReactNode
  // A third line only for a source that keeps failing: what to do about it
  let hint: string | null = null
  if (syncing || run?.status === 'running') {
    line = (
      <span className="inline-flex items-center gap-1.5">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Syncing now
      </span>
    )
  } else if (source.paused) {
    line = `Paused${run ? ` · last synced ${when.format(new Date(run.startedAt))}` : ''}`
  } else if (!run) {
    line = 'Not read yet: at the next radar run, or Read them now above'
  } else if (run.status === 'failed') {
    const days = source.failingDays
    line = (
      <span className="text-bad" title={run.error ?? undefined}>
        {days >= FAILING_HINT_DAYS ? `Failing ${days} days` : `Sync failed ${when.format(new Date(run.startedAt))}`}
        {run.error && ` · ${run.error}`}
      </span>
    )
    if (days >= FAILING_HINT_DAYS)
      hint = aggregator
        ? 'The search may match too many jobs now: add a narrower one.'
        : 'Moved to another system? Paste its new careers link in Add sources.'
  } else {
    const changes = [
      run.newCount && `${run.newCount} new`,
      run.updatedCount && `${run.updatedCount} updated`,
      run.closedCount && `${run.closedCount} closed`,
    ].filter(Boolean)
    line = `Synced ${when.format(new Date(run.startedAt))} · ${changes.length ? changes.join(', ') : 'no changes'}`
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-[13px]">
      {open}
      <span className="truncate text-muted-foreground">{line}</span>
      {hint && <span className="text-[12.5px] text-faint">{hint}</span>}
    </div>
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

  const aggregator = AGGREGATORS.has(source.provider)
  return (
    <li className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-3.5">
        {/* What it reads: a company's board, or a saved search on a job site */}
        <div className={cn('flex items-center gap-3', COL_WHAT)}>
          <div
            aria-hidden
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-[9px] font-heading text-[17px] font-bold',
              aggregator ? 'bg-ai-bg text-ai' : 'bg-accent text-primary',
            )}
          >
            {aggregator ? <Search className="size-[18px]" /> : name[0]}
          </div>
          <div className="flex min-w-0 flex-col">
            <b className="truncate font-semibold" title={aggregator ? searchWords(source.boardId) : name}>
              {aggregator ? searchWords(source.boardId) : name}
            </b>
            <span className="truncate text-[13px] text-muted-foreground" title={boardLabel(source)}>
              {aggregator
                ? `Job-site search on ${PROVIDER_NAME[source.provider]} · ${searchWhere(source.boardId, source.provider)}`
                : `Company board on ${PROVIDER_NAME[source.provider]} · ${source.boardId}`}
            </span>
          </div>
        </div>
        <div className={COL_STATUS}>
          <SourceStatus source={source} syncing={sync.isPending} />
        </div>
        <div className={cn('flex items-center justify-end gap-3', COL_ACTIONS)}>
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            {/* The tooltip's trigger is a span around the switch: on the switch
                itself it overwrote data-state, which draws it on or off, so
                the thumb jumped about. A screen reader gets the tip through
                aria-describedby */}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                <Switch
                  checked={!source.paused}
                  disabled={pause.isPending}
                  onCheckedChange={(on) => {
                    setLast('pause')
                    pause.mutate(!on)
                  }}
                  aria-label={`Watch ${name}`}
                  aria-describedby={`watch-tip-${source.id}`}
                />
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-64">
                Turn off to pause: the radar skips it and its jobs stay in the feed as they were.
              </TooltipContent>
            </Tooltip>
            <span id={`watch-tip-${source.id}`} className="sr-only">
              Turn off to pause: the radar skips it and its jobs stay in the feed as they were.
            </span>
            <span className="w-[52px]">{source.paused ? 'Paused' : 'Watching'}</span>
          </label>
          {/* Icon buttons, as for edit and remove elsewhere */}
          <div className="flex gap-1">
            {/* The tooltip on a span: a disabled button gets no pointer
                events, and a paused source should still say why it can't sync */}
            <IconTip
              label={
                source.paused
                  ? 'Paused: turn Watching on to sync'
                  : syncingAll || source.lastRun?.status === 'running'
                    ? 'Syncing now'
                    : 'Sync now: read this board again'
              }
            >
            <span className="inline-flex">
            <button
              type="button"
              // The same colour as Delete beside it, whether it can be
              // pressed or not: a sync that can't start now just doesn't
              // start (the tooltip says why), it isn't greyed out
              className={cn(ICON_BTN, 'disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted-foreground')}
              disabled={source.paused || sync.isPending || syncingAll || source.lastRun?.status === 'running'}
              onClick={() => {
                setLast('sync')
                sync.mutate()
              }}
              aria-label={`Sync ${name} now`}
            >
              <RefreshCw
                className={cn('size-4', (sync.isPending || source.lastRun?.status === 'running') && 'animate-spin')}
                aria-hidden
              />
            </button>
            </span>
            </IconTip>
            <IconTip label="Delete this source">
            <button
              type="button"
              className={cn(ICON_BTN, 'hover:text-bad')}
              onClick={() => setConfirming(true)}
              aria-label={`Delete ${name}`}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
            </IconTip>
          </div>
        </div>
      </div>
      {error && last !== 'remove' && (
        <p role="alert" className="-mt-2 px-4 pb-3 text-xs text-bad">
          {errorText(error)}
        </p>
      )}
      {confirming && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-bad-bg px-4 py-3">
          <span className="min-w-0 flex-[1_1_300px] text-sm">
            <b>Delete {name}?</b> {deleteQuestion(source)}
            {remove.isError && (
              <span role="alert" className="block text-bad">
                {errorText(remove.error)}
              </span>
            )}
          </span>
          <span className="flex shrink-0 gap-1.5">
            {/* Focus lands on the safe choice, so a keyboard user hears the question */}
            <Button size="sm" variant="outline" autoFocus onClick={() => setConfirming(false)} disabled={remove.isPending}>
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
      )}
    </li>
  )
}

type TableProps = { sources: Source[]; syncingAll: boolean }

type Kind = 'all' | 'company' | 'search'
const KINDS: [Kind, string][] = [
  ['all', 'All'],
  ['company', 'Companies'],
  ['search', 'Job-site searches'],
]

// The three columns, the same for the header and every row, so they line up
const COL_WHAT = 'min-w-0 flex-[1_1_260px]'
const COL_STATUS = 'min-w-0 flex-[1_1_240px]'
const COL_ACTIONS = 'w-[200px] shrink-0'
const HEAD = 'text-[11.5px] font-semibold tracking-[.05em] text-faint uppercase'

export function SourcesTable({ sources, syncingAll }: TableProps) {
  // One delete confirmation at a time, as in the prototype: opening another
  // closes the first
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  // Finding one among many: by its kind, and by any word it shows
  const [kind, setKind] = useState<Kind>('all')
  const [q, setQ] = useState('')
  const isSearch = (s: Source) => AGGREGATORS.has(s.provider)
  const count = (k: Kind) => (k === 'all' ? sources.length : sources.filter((s) => isSearch(s) === (k === 'search')).length)
  const needle = q.trim().toLowerCase()
  const listed = sources.filter(
    (s) =>
      (kind === 'all' || isSearch(s) === (kind === 'search')) &&
      (!needle ||
        [s.company.name, s.boardId, PROVIDER_NAME[s.provider], isSearch(s) ? searchWhere(s.boardId, s.provider) : '']
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  )
  return (
    // A list of rows, not a table: each source reads as a sentence (what it
    // reads, how many jobs, when it last synced), so no column needs a tip
    // A long list scrolls in its own box under a header that stays, so it
    // reads as a table you can scroll: the searches and Add sources stay
    // within reach instead of pages below
    // A section like the others on the page: its title, then finding a
    // source (search on the left, its kind on the right), then the list
    <section className={cn(CARD, 'gap-3')} aria-labelledby="your-sources-title">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 id="your-sources-title" className="text-[17px]">
            Your sources
          </h2>
          <InfoTip label="Companies and job-site searches">
            Two kinds of source. A company is one company’s own job board on its hiring system (Greenhouse, Lever,
            Ashby, Personio, Teamtailor, Workable): every job it lists is that company’s. A job-site search is a saved
            search on a job site such as Himalayas or Remotive, which lists jobs from many companies: the radar runs it every
            day and takes what matches its keywords, country and level.
          </InfoTip>
        </div>
        <p className="text-sm text-muted-foreground">What the radar checks every day: company boards and searches on job sites.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative w-full max-w-72">
          <span className="sr-only">Find a source</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a company or search"
            className={cn(INPUT, 'w-full pl-8')}
          />
        </label>
        <div className={SEG} role="group" aria-label="Show sources">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              className={cn(SEG_ITEM, kind === k && SEG_ON)}
              onClick={() => setKind(k)}
            >
              {label} <span className="text-faint tabular-nums">{count(k)}</span>
            </button>
          ))}
        </div>
      </div>
    <div className="overflow-hidden rounded-lg border bg-card">
      <div aria-hidden className="flex flex-wrap items-center gap-x-5 border-b bg-card px-4 py-2.5 max-md:hidden">
        <span className={cn(HEAD, COL_WHAT)}>Board or search</span>
        <span className={cn(HEAD, COL_STATUS)}>Jobs and last sync</span>
        <span className={cn(HEAD, COL_ACTIONS, 'text-right')}>Watching · actions</span>
      </div>
    {/* relative: the screen-reader text in each row is placed against this
        box, so it scrolls and clips with the rows instead of stretching the
        page far below them */}
    <ul className="relative flex max-h-[560px] flex-col divide-y overflow-y-auto overscroll-contain">
      {listed.length === 0 && (
        <li className="px-4 py-6 text-center text-sm text-muted-foreground">
          No source matches{needle ? ` “${q.trim()}”` : ''}.
        </li>
      )}
      {listed.map((source) => (
        <SourceRow
          key={source.id}
          source={source}
          confirming={confirmingId === source.id}
          setConfirming={(on) => setConfirmingId(on ? source.id : null)}
          syncingAll={syncingAll}
        />
      ))}
    </ul>
    </div>
    </section>
  )
}
