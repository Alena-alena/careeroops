import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, Loader2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { InfoTip } from '@/components/info-tip'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api'
import { BTN_PLAIN, BTN_SM, CARD, SEG, SEG_ITEM, SEG_ON } from '@/lib/styles'
import { cn } from '@/lib/utils'
import {
  addSource,
  BACKGROUND_MAX,
  BATCH_MAX,
  catalogKey,
  checkLinks,
  closeImport,
  fetchImport,
  fetchSources,
  importKey,
  PROVIDER_NAME,
  sourcesKey,
  startImport,
  type BatchItem,
  type ImportLatest,
  missesKey,
  type Source,
} from '@/lib/sources'

type Tone = 'ok' | 'warn' | 'bad' | 'secondary'

const added = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

// "Found by name: Ashby · linear · ", before the result of a line that was a
// company's name or site
function foundHow(item: BatchItem): string {
  if (!('foundBy' in item) || !item.foundBy) return ''
  const how = item.foundBy === 'name' ? 'Found by name, check it’s them' : 'Found on its page'
  return `${how}: ${PROVIDER_NAME[item.provider]} · ${item.boardId} · `
}

// Rows ticked after a check: ready boards from links and from a site's page.
// A board found by guessing the name may be another company ("Apple", or a
// header line "Companies"), so it waits for a tick by hand; "Select all
// ready" still takes it.
function preselect(items: BatchItem[]): Record<number, boolean> {
  return Object.fromEntries(
    items.flatMap((item, i) => (item.status === 'found' && item.foundBy !== 'name' ? [[i, true]] : [])),
  )
}

// Badge and explanation for one checked line. `sources` names the source a
// duplicate line already is.
// A result in three parts: its label, a short line that differs from row to
// row (a name, a board), and the explanation that is the same for every row
// of its kind, behind a "?" instead of repeated under each one
function describe(
  item: BatchItem,
  sources: Source[] | undefined,
): [label: string, tone: Tone, detail: string, tip?: string] {
  switch (item.status) {
    case 'found':
      return ['Ready to add', 'ok', `${foundHow(item)}${item.companyName} · ${item.jobCount} open jobs`]
    case 'duplicate': {
      const source = sources?.find((s) => s.id === item.sourceId)
      return [
        'Already on the radar',
        'secondary',
        source ? `${source.company.name}, added ${added.format(new Date(source.createdAt))}` : 'This board is already a source',
      ]
    }
    case 'aggregator':
      if (item.retired) {
        return ['Not read any more', 'bad', `${item.name}: ${item.retired}`]
      }
      if (item.supported) {
        return [
          'Add it as a search',
          'warn',
          `${item.name} is a job site: the radar reads it through a saved search`,
          'A job site lists jobs from many companies, so a link to one of its pages is no source. Make a search on it in Searches on job sites, below: keywords and where, and the radar runs it every day.',
        ]
      }
      return [
        'Not supported yet',
        'warn',
        `${item.name} · added to your wishlist`,
        'A job aggregator CareerOops can’t read yet: each one needs a small reader in the API. The wishlist in Searches on job sites decides which comes next.',
      ]
    case 'repeat':
      return ['Repeated in the list', 'secondary', `Same board as line ${item.sameAs + 1}; checked once`]
    case 'not_found':
      return [
        'Not found',
        'bad',
        `${PROVIDER_NAME[item.provider]} has no board “${item.boardId}”`,
        'The system answered 404 for this board name. Check the spelling; the company may also have moved to another system.',
      ]
    case 'unavailable':
      return ['No answer', 'warn', 'Check again in a minute', 'The job board did not answer this time.']
    case 'unsupported':
      if (item.provider) return ['Not supported', 'warn', `${PROVIDER_NAME[item.provider]} boards are not supported yet`]
      return [
        // Every line that is no board link is looked for as a name or a
        // site: not finding one is what happened
        'No board found',
        'warn',
        '',
        'No board on Greenhouse, Lever, Ashby, Personio, Teamtailor or Workable: not a board link, no board under this name, and none linked on its page. Open any job on the company’s careers page: the job board link it leads to usually works. Searches on job sites (Himalayas, Remotive and others) are added in their own section below.',
      ]
  }
}

const SUMMARY: [BatchItem['status'], string, Tone][] = [
  ['found', 'ready to add', 'ok'],
  ['duplicate', 'already on the radar', 'secondary'],
  ['repeat', 'repeated in the list', 'secondary'],
  ['unsupported', 'not supported', 'warn'],
  ['aggregator', 'not supported yet', 'warn'],
  ['not_found', 'not found', 'bad'],
  ['unavailable', 'no answer', 'warn'],
]

// The prototype's tip
const TIMING_TIP =
  'Each link is a request to the company’s job board. CareerOops checks 5 at a time, about a second each, so as not to overload those sites. Up to 50 links: about 10 s, checked while you wait. 51 to 1000: checked in the background, about 1 minute per 300 links; you can close the page and the results wait here. Only have company names? Paste them: each is tried as a board name on each system, and a site’s careers page is read for a board link; that takes a few seconds per name.'

// About 300 links a minute: 5 at a time, a second or so each, with pauses
const PER_MINUTE = 300
const timeFor = (n: number) => {
  const sec = Math.max(2, Math.ceil(n / 5))
  return sec < 60 ? `about ${sec} s` : `about ${Math.ceil(n / PER_MINUTE)} min`
}

// What the check does, per link: the prototype's steps up to the ones that
// need settings and the AI (later milestones)
const STEPS: [title: string, detail: string][] = [
  [
    'Recognise the link',
    'Work out the system (Greenhouse, Lever, Ashby, Personio, Teamtailor or Workable) and the board ID from the URL. A company name or site: try its name as a board on each system, then look for a board link on its careers page',
  ],
  ['Fetch the public feed', 'Call the board’s public job feed once, without saving anything'],
  ['Read the jobs', 'Make sure the answer is a list of jobs we can read: title, location, link'],
  ['Check it isn’t on the radar already', 'Compare with the sources already added, so nothing is doubled'],
]

type Show = 'all' | 'ready' | 'problems'

const toLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

// The prototype's estimate as you paste: right here up to 50, in the
// background up to 1000
function estimate(n: number): string {
  if (n === 0) return ''
  if (n > BACKGROUND_MAX)
    return `${n} links: the limit is ${BACKGROUND_MAX} at a time. Split the list and check the rest after.`
  if (n <= BATCH_MAX) return `${n} ${n === 1 ? 'link' : 'links'} · ${timeFor(n)} to check, right here`
  return `${n} links · ${timeFor(n)} to check, in the background: you can leave this page and come back`
}

// "about 1 min left", from the lines still to check
function timeLeft(n: number): string {
  const sec = Math.ceil(n / 5)
  return sec < 60 ? 'less than a minute left' : `about ${Math.ceil(n / PER_MINUTE)} min left`
}

// The prototype's "So far: 96 ready to add, 21 already on the radar…"
const soFar = (counts: Extract<ImportLatest, { links: string[] }>['counts']) =>
  SUMMARY.filter(([status]) => counts[status])
    .map(([status, words]) => `${counts[status]} ${words}`)
    .join(', ')

// What happened to a ticked row when Add ran: added, or the API's reason
type Outcome = { ok: true } | { ok: false; message: string }

// onClose: the card's own × (none while the list is empty: adding is then
// the only thing to do on the page, so the card stays open)
export function AddSources({ onClose }: { onClose?: () => void }) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  // The last check's results. The box empties once a check is done, so the
  // results stay until the next check replaces them, whatever is typed
  const [checked, setChecked] = useState<{ key: string; items: BatchItem[] } | null>(null)
  // Ticked rows by line index; found rows start ticked
  const [selected, setSelected] = useState<Record<number, boolean>>({})
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({})
  const [show, setShow] = useState<Show>('all')
  // Same cache as the table below: names the source of a duplicate line
  const { data: sources } = useQuery({ queryKey: sourcesKey, queryFn: fetchSources })
  // The background check of a long list: polled while it runs. Its result
  // stays on the server, so leaving the page loses nothing.
  const imports = useQuery({
    queryKey: importKey,
    queryFn: fetchImport,
    refetchInterval: (query) => (query.state.data?.batch?.status === 'running' ? 2_000 : false),
  })
  const latest = imports.data?.batch ? imports.data : null
  const background = latest?.batch.status === 'running' ? latest : null
  // The finished list already put into the form, so it is put in once
  const [shownBatch, setShownBatch] = useState<number | null>(null)

  const lines = toLines(text)
  // Hidden while a list runs: a re-check of the same text would otherwise
  // show last time's rows under the new progress
  const results = !background && checked ? checked.items : null

  // A list checked in the background: its lines back in the box (after a
  // reload, or while it runs), and its results in the table once done, with
  // the ready rows ticked, as after a check here. Set during render, like
  // the Sources page's open card: state follows the data, no effect needed.
  if (latest && latest.batch.id !== shownBatch) {
    if (latest.batch.status === 'running') {
      if (!text) setText(latest.links.join('\n'))
    } else if (latest.items) {
      setShownBatch(latest.batch.id)
      // Done: the box empties for the next list, as after a check here
      setText('')
      setChecked({ key: latest.links.join('\n'), items: latest.items })
      setSelected(preselect(latest.items))
      setOutcomes({})
      setShow('all')
    }
  }

  // Starting a long list: the answer is the running list, shown at once
  const startBackground = useMutation({
    mutationFn: startImport,
    onSuccess: (batch, links) => {
      const running: ImportLatest = { batch, links, counts: {}, items: null }
      queryClient.setQueryData(importKey, running)
    },
    // A list started in another tab is running: show its progress here
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'import_busy') {
        void queryClient.invalidateQueries({ queryKey: importKey })
      }
    },
  })

  const check = useMutation({
    mutationFn: checkLinks,
    onSuccess: (items, links) => {
      // Lines it couldn't add are remembered on the server: the list below
      void queryClient.invalidateQueries({ queryKey: missesKey })
      // A link to a known aggregator went on the wishlist: the card shows it
      if (items.some((i) => i.status === 'aggregator')) {
        void queryClient.invalidateQueries({ queryKey: catalogKey })
      }
      setChecked({ key: links.join('\n'), items })
      setSelected(preselect(items))
      setOutcomes({})
      setShow('all')
      // The lines are in the results now: the box is free for the next list
      setText('')
    },
  })

  const chosen = results ? results.flatMap((_, i) => (selected[i] && !outcomes[i]?.ok ? [i] : [])) : []

  // One request per source, one after another: at most 50, and each add
  // checks its board again on the server, so a burst would hit the board
  // as hard as the check did
  const add = useMutation({
    mutationFn: async (indices: number[]) => {
      for (const i of indices) {
        try {
          // A name or a site adds the board found for it
          const item = results![i]
          await addSource(('boardUrl' in item && item.boardUrl) || item.link)
          setOutcomes((prev) => ({ ...prev, [i]: { ok: true } }))
        } catch (err) {
          const message = err instanceof ApiError ? err.message : 'Could not reach the API'
          setOutcomes((prev) => ({ ...prev, [i]: { ok: false, message } }))
        }
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: missesKey })
      return queryClient.invalidateQueries({ queryKey: sourcesKey })
    },
  })

  const busy = check.isPending || add.isPending || startBackground.isPending || !!background

  // Up to 50 links here; more go to the server. A short check replaces a
  // finished long list, so the old one does not come back after a reload.
  const runCheck = () => {
    if (lines.length > BATCH_MAX) return startBackground.mutate(lines)
    if (latest && !background) {
      void closeImport(latest.batch.id)
        .catch(() => undefined)
        .then(() => queryClient.setQueryData<ImportLatest>(importKey, { batch: null }))
    }
    check.mutate(lines)
  }
  // Clear: the results go, here and (a finished long list) on the server,
  // so they don't come back after a reload. Added sources stay added
  const clearResults = () => {
    if (latest && !background) {
      void closeImport(latest.batch.id)
        .catch(() => undefined)
        .then(() => queryClient.setQueryData<ImportLatest>(importKey, { batch: null }))
    }
    setChecked(null)
    setSelected({})
    setOutcomes({})
    setShow('all')
  }
  const checkError = check.error ?? startBackground.error
  const addedCount = Object.values(outcomes).filter((o) => o.ok).length

  // Ready rows not added yet: what "Select all ready" ticks
  const readyIndices = results?.flatMap((item, i) => (item.status === 'found' && !outcomes[i]?.ok ? [i] : [])) ?? []
  // Added rows leave the results: they are in the list of sources now
  const left = results?.map((item, i) => [item, i] as const).filter(([, i]) => !outcomes[i]?.ok) ?? []
  const leftReady = left.filter(([item]) => item.status === 'found').length
  // The summary under the table counts what is left too
  const count = (status: BatchItem['status']) => left.filter(([r]) => r.status === status).length
  const shown = left.filter(([item]) => show === 'all' || (show === 'ready') === (item.status === 'found'))

  return (
    <section id="add-sources" className={CARD} aria-labelledby="add-sources-title">
      {/* Closed by its own ×, where the eye is when done, instead of the page's
          "+ Add sources" turning into "Close" */}
      {/* Title and its line together, as every section's head */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
        <h2 id="add-sources-title" className="text-[17px]">
          Add sources
        </h2>
        <label htmlFor="links" className="text-sm text-muted-foreground">
          Paste a company’s careers link or just its name, one per line. <b className="font-semibold text-foreground">Check</b>{' '}
          finds each company’s job board; then you tick the ones to add. Nothing is saved before that.
        </label>
        </div>
        {onClose && (
          <Button variant="ghost" size="sm" className="-my-1 -mr-1.5 text-muted-foreground" aria-label="Close Add sources" onClick={onClose}>
            <X aria-hidden />
            Close
          </Button>
        )}
      </div>
      <Textarea
        id="links"
        rows={5}
        // A long list scrolls inside the box instead of stretching the page
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
        aria-describedby="links-estimate"
        placeholder={'For example:\nhttps://job-boards.greenhouse.io/netlify\nLinear\nn8n.io'}
        className="max-h-56 overflow-y-auto rounded-[9px] bg-card px-3 py-2 font-mono text-[13px]"
      />
      <div className="flex items-center justify-between gap-4">
        {/* How long the check takes, and whether you can leave: worth seeing
            before pressing Check, so it reads as a note, not small print */}
        <span
          id="links-estimate"
          aria-live="polite"
          className={cn(
            'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium',
            lines.length === 0
              ? 'invisible'
              : lines.length > BACKGROUND_MAX
                ? 'bg-bad-bg text-bad'
                : lines.length > BATCH_MAX
                  ? 'bg-warn-bg text-warn'
                  : 'bg-accent text-primary',
          )}
        >
          <Clock className="size-4 shrink-0" aria-hidden />
          {estimate(lines.length) || 'Nothing to check yet'}
        </span>
        {/* The panel's main action: always filled, never a pale outline */}
        <Button
          className="h-10 px-5 text-[14px] font-semibold"
          disabled={busy || lines.length === 0 || lines.length > BACKGROUND_MAX}
          onClick={runCheck}
        >
          <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Checking…</>, 'Check']}>
            {(check.isPending || background) && <Loader2 className="animate-spin" aria-hidden />}
            {check.isPending || background ? 'Checking…' : 'Check'}
          </StableLabel>
        </Button>
      </div>
      {checkError && (
        <p role="alert" className="text-sm text-bad">
          {checkError instanceof ApiError ? checkError.message : 'Could not reach the API'}
        </p>
      )}

      {background && (
        // The prototype's background progress card
        <div role="status" className="flex flex-col gap-2 rounded-lg bg-muted px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-semibold">
              <Loader2 className="inline size-[13px] animate-spin align-[-2px]" aria-hidden /> Checking in the
              background · {background.batch.done} of {background.batch.total}
            </b>
            <span className="text-sm text-muted-foreground">{timeLeft(background.batch.total - background.batch.done)}</span>
          </div>
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-border">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${Math.round((background.batch.done / background.batch.total) * 100)}%` }}
            />
          </div>
          <span className="text-sm text-faint">
            {soFar(background.counts) ? `So far: ${soFar(background.counts)}. ` : ''}You can leave this page; the
            results wait here.
          </span>
        </div>
      )}

      {results && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* The prototype's .seg2 */}
            <div className={SEG} role="group" aria-label="Show rows">
              {(
                [
                  ['all', `All ${left.length}`],
                  ['ready', `Ready ${leftReady}`],
                  ['problems', `Needs a look ${left.length - leftReady}`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={show === key}
                  onClick={() => setShow(key)}
                  className={cn(SEG_ITEM, show === key && SEG_ON)}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Done with this list: the table goes, the box is ready for the next */}
            <button type="button" className={cn(BTN_SM, BTN_PLAIN, 'gap-1.5')} disabled={busy} onClick={clearResults}>
              <X className="size-3.5" aria-hidden />
              Clear results
            </button>
          </div>
          {addedCount > 0 && (
            <p role="status" className="-mt-1 text-sm text-ok">
              ✓ {addedCount} {addedCount === 1 ? 'source is' : 'sources are'} on the radar now, in the list below
            </p>
          )}
          {/* A long list scrolls in its own box under a header that stays */}
          {/* relative: the screen-reader text inside is placed against this
              box, so it is clipped with the rows instead of stretching the
              page below them */}
          {/* The inner Table's own sideways scroller is switched off, so the
              header sticks to this box, the one that scrolls */}
          <div className="relative max-h-[420px] overflow-auto rounded-lg border [&>[data-slot=table-container]]:overflow-visible">
            <Table className="min-w-[600px] table-fixed">
              {/* The line under the header is drawn as a shadow: a border
                  scrolls away with the rows under a sticky header */}
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
                <TableRow>
                  <TableHead className="w-10">
                    {/* Every ready row at once, or none: half-ticked when some are.
                        Only where there are ready rows to tick (not under
                        Needs a look) */}
                    <Checkbox
                      checked={
                        readyIndices.length > 0 && readyIndices.every((i) => selected[i])
                          ? true
                          : readyIndices.some((i) => selected[i])
                            ? 'indeterminate'
                            : false
                      }
                      // Under Needs a look there is nothing here to tick
                      disabled={busy || readyIndices.length === 0 || !shown.some(([item]) => item.status === 'found')}
                      onCheckedChange={(on) =>
                        setSelected(on === true ? Object.fromEntries(readyIndices.map((i) => [i, true])) : {})
                      }
                      aria-label="Select every ready source"
                    />
                  </TableHead>
                  <TableHead>What you pasted</TableHead>
                  <TableHead className="w-[48%]">Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="py-4 text-muted-foreground">
                      {left.length === 0 ? 'Every source was added. Paste the next list above.' : 'Nothing in this view.'}
                    </TableCell>
                  </TableRow>
                )}
                {shown.map(([item, i]) => {
                  const [label, tone, detail, tip] = describe(item, sources)
                  const outcome = outcomes[i]
                  return (
                    <TableRow key={i} className={cn(item.status !== 'found' && 'bg-muted/30')}>
                      <TableCell className="py-3 align-top">
                        {/* Every row has its box, so the rows line up; only a
                            ready board can be ticked */}
                        <Checkbox
                          checked={item.status === 'found' && !!selected[i]}
                          disabled={item.status !== 'found' || busy || outcome?.ok}
                          onCheckedChange={(on) => setSelected((prev) => ({ ...prev, [i]: on === true }))}
                          aria-label={item.status === 'found' ? `Add ${item.companyName}` : `${item.link}: ${label}, can’t be added`}
                        />
                      </TableCell>
                      <TableCell className="py-3 align-top whitespace-normal">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[13.5px] break-all text-foreground">{item.link}</span>
                          {'provider' in item && item.provider && (
                            <span className="text-[12.5px] text-muted-foreground">{PROVIDER_NAME[item.provider]}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-3 align-top whitespace-normal">
                        <div className="flex flex-col items-start gap-1">
                          {outcome ? (
                            <>
                              <Badge variant={outcome.ok ? 'ok' : 'bad'}>{outcome.ok ? 'Added' : 'Not added'}</Badge>
                              {!outcome.ok && <span className="text-[12.5px] text-muted-foreground">{outcome.message}</span>}
                            </>
                          ) : (
                            <>
                              <span className="inline-flex items-center gap-1.5">
                                <Badge variant={tone}>{label}</Badge>
                                {tip && <InfoTip label={`About “${label}”`}>{tip}</InfoTip>}
                              </span>
                              {detail && <span className="text-[12.5px] text-muted-foreground">{detail}</span>}
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {/* Under the rows, after choosing them: what the check found, as
              counts in the colours of their rows, and the one action */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border bg-muted/40 px-4 py-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <b className="text-sm font-semibold">
                {count('found') > 0
                  ? `${chosen.length} of ${count('found')} ready ${count('found') === 1 ? 'board' : 'boards'} ticked`
                  : 'Nothing ready to add'}
              </b>
              <div className="flex flex-wrap gap-1.5">
                {SUMMARY.filter(([status]) => count(status) > 0).map(([status, words, tone]) => (
                  <Badge key={status} variant={tone}>
                    {count(status)} {words}
                  </Badge>
                ))}
              </div>
            </div>
            <Button disabled={busy || chosen.length === 0} onClick={() => add.mutate(chosen)}>
              {/* Room for a spinner and a three-digit count, so ticking rows
                  doesn't resize the button */}
              <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Add 888 sources</>]}>
                {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
                {`Add ${chosen.length} ${chosen.length === 1 ? 'source' : 'sources'}`}
              </StableLabel>
            </Button>
          </div>
        </>
      )}

      {/* The prototype's details.explain and .steps */}
      {/* Block, not flex: a flex gap would count the hidden steps' box too and
          leave more room under the summary than above it while closed */}
      {/* A quiet panel: there when wanted, not shouting */}
      <details className="rounded-[10px] bg-muted px-4 py-2.5 text-[13px] text-muted-foreground">
        <summary className="font-medium text-foreground">How the check works</summary>
        <p className="mt-1.5">
          It knows Greenhouse, Lever, Ashby, Personio, Teamtailor and Workable boards. {TIMING_TIP}
        </p>
        <ol className="mt-1.5 flex flex-col">
          {STEPS.map(([title, detail], i) => (
            <li key={title} className="grid grid-cols-[26px_minmax(0,1fr)] gap-2.5 border-t py-[9px] first:border-t-0">
              <span className="grid size-[22px] place-items-center rounded-full bg-card text-xs font-bold text-faint">
                {i + 1}
              </span>
              <div className="flex flex-col">
                <b className="font-semibold text-foreground">{title}</b>
                <span>{detail}</span>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </section>
  )
}
