import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { PageTitle } from '@/components/page-title'
import { Logo } from '@/components/jobs/job-card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { daysAgo, formatDate, safeUrl } from '@/lib/format'
import { fetchJob, jobsKey, type JobDetail } from '@/lib/jobs'
import { PROVIDER_NAME } from '@/lib/sources'
import { CARD, CARD_LOW, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function JobPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const id = Number(useParams().id)
  const valid = Number.isInteger(id) && id > 0
  const job = useQuery({
    queryKey: [...jobsKey, id],
    queryFn: () => fetchJob(id),
    enabled: valid,
    // A 404 will not turn into a job by asking again
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  })

  const back = (
    // The prototype's back link: accent, no underline
    <Link
      to="/feed"
      className="self-start text-primary no-underline hover:underline"
      // Came here from the feed: one step back returns to it as it was, with
      // every Show more page still in the cache. A direct link (no history
      // in the app: key "default") opens the feed fresh.
      onClick={(e) => {
        if (location.key === 'default') return
        e.preventDefault()
        navigate(-1)
      }}
    >
      ← Back to feed
    </Link>
  )

  if (!valid || (job.error instanceof ApiError && job.error.status === 404)) {
    return (
      <Page>
        {back}
        <div className={cn(CARD, 'items-center px-5 py-11 text-center text-muted-foreground')}>
          <PageTitle title="Job not found" />
          <p>This job isn’t on the radar. It may have been removed with its source.</p>
        </div>
      </Page>
    )
  }
  if (job.isPending) {
    return (
      <Page aria-label="Loading the job">
        {back}
        <Skeleton className="h-36 rounded-xl" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </Page>
    )
  }
  if (job.isError) {
    return (
      <Page>
        {back}
        <div role="alert" className={cn(CARD, 'items-center px-5 py-11 text-center text-muted-foreground')}>
          <b className="font-heading text-base text-bad">Could not load this job</b>
          <p>The API did not answer.</p>
          <button
            type="button"
            onClick={() => job.refetch()}
            className="rounded-[9px] border bg-card px-3.5 py-[7px] text-[13.5px] text-foreground hover:border-faint"
          >
            Try again
          </button>
        </div>
      </Page>
    )
  }

  const j = job.data
  const original = safeUrl(j.applyUrl)
  return (
    <Page>
      {back}
      {j.closedAt && (
        // The prototype's .banner.warn
        <div role="status" className="flex flex-col gap-0.5 rounded-xl bg-warn-bg px-4 py-[11px]">
          <b className="text-warn">This job is closed</b>
          <span>
            It disappeared from {j.company.name}’s job board on {formatDate(j.closedAt)}. Your status and notes are
            kept.
          </span>
        </div>
      )}
      <section className={cn(CARD, j.closedAt && CARD_LOW)}>
        <div className="flex items-start gap-3.5">
          <Logo name={j.company.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <PageTitle title={j.title} />
            <span className="text-muted-foreground">
              {[
                j.company.name,
                j.locationRaw,
                j.postedAt ? `posted ${daysAgo(j.postedAt)}` : `found ${daysAgo(j.firstSeenAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              {original && (
                <>
                  {' · '}
                  <a href={original} target="_blank" rel="noreferrer" className="whitespace-nowrap text-primary">
                    Open original posting ↗
                  </a>
                </>
              )}
            </span>
          </div>
        </div>
        {(j.isNew || j.closedAt || j.application?.appliedAt) && (
          <div className="flex flex-wrap gap-2">
            {j.isNew && <span className={cn(PILL, 'bg-accent text-primary')}>New in the last sync</span>}
            {j.closedAt && <span className={cn(PILL, 'bg-bad-bg text-bad')}>Closed {formatDate(j.closedAt)}</span>}
            {j.application?.appliedAt && (
              <span className={cn(PILL, 'bg-ok-bg text-ok')}>Applied {formatDate(j.application.appliedAt)}</span>
            )}
          </div>
        )}
        <StatusButtons job={j} size="md" />
      </section>

      {/* The prototype's .cols: the posting, and a 300px column for my notes */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className={CARD}>
          <h2 className="text-[17px]">The posting</h2>
          {j.descriptionText ? (
            // Plain text from the board: paragraphs and lists kept by the
            // normalizer, shown as text, never as HTML
            <div className="text-muted-foreground whitespace-pre-wrap">{j.descriptionText}</div>
          ) : (
            <p className="text-muted-foreground">The board sent no description for this job.</p>
          )}
          <p className="text-[12.5px] text-faint">
            {j.source
              ? `via ${PROVIDER_NAME[j.source.provider]} · ${j.source.boardId} · `
              : 'Its source was deleted; kept because you marked it · '}
            last seen on the board {formatDate(j.lastSeenAt)}
          </p>
        </section>
        <NoteCard job={j} />
      </div>
    </Page>
  )
}

// The prototype's .main: 18px between blocks
function Page(props: React.ComponentProps<'div'>) {
  return <div {...props} className="flex flex-col gap-[18px]" />
}

// Saves a second after typing stops, and when the field loses focus.
// The status is sent as it is, since PUT replaces both fields.
function NoteCard({ job }: { job: JobDetail }) {
  const save = useSaveApplication(job.id)
  const saved = job.application?.note ?? ''
  const [text, setText] = useState(saved)
  const dirty = text.trim() !== saved
  // The text this field last sent: a note saved elsewhere (another tab, a
  // refetch) replaces the field only when nothing typed here is waiting
  const lastSaved = useRef(saved)
  useEffect(() => {
    if (saved !== lastSaved.current && !dirty) setText(saved)
    lastSaved.current = saved
  }, [saved, dirty])

  const note = text.trim() || null
  const flush = () => {
    if (!dirty || save.isPending) return
    save.mutate({ note })
  }
  // The text whose save just failed is not sent again on its own: the
  // timer below would otherwise retry it every second while the API is
  // down. Typing more, leaving the field or Try again sends it.
  const failed = save.isError && save.variables && 'note' in save.variables && save.variables.note === note
  useEffect(() => {
    if (!dirty || failed) return
    const timer = setTimeout(flush, 1000)
    return () => clearTimeout(timer)
  })

  return (
    <section className={CARD}>
      <h2 className="text-[17px]">My notes</h2>
      {/* The prototype's .field: the label above, 13px, muted */}
      <label htmlFor="note" className="-mb-1.5 text-[13px] text-muted-foreground">
        Private note for this application
      </label>
      <textarea
        id="note"
        rows={4}
        className="min-h-[70px] w-full resize-y rounded-[9px] border bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        maxLength={5000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={flush}
        placeholder="For example: ask about the share of time on site vs remote"
      />
      <p className="-mt-1.5 text-[12.5px] text-faint" aria-live="polite">
        {save.isPending ? 'Saving…' : save.isError ? '' : dirty ? 'Not saved yet' : saved ? 'Saved' : ''}
      </p>
      {save.isError && (
        <p role="alert" className="text-xs text-bad">
          Not saved: {save.error instanceof ApiError ? save.error.message : 'the API did not answer'}.{' '}
          <button type="button" className="font-medium text-primary hover:underline" onClick={flush}>
            Try again
          </button>
        </p>
      )}
    </section>
  )
}
