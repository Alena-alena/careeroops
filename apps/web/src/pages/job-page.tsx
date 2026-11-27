import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { PageTitle } from '@/components/page-title'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { daysAgo, formatDate, safeUrl } from '@/lib/format'
import { fetchJob, jobsKey, type JobDetail } from '@/lib/jobs'
import { PROVIDER_NAME } from '@/lib/sources'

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
    <Link
      to="/feed"
      className="text-sm text-muted-foreground hover:underline"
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
      <div className="space-y-4">
        {back}
        <PageTitle title="Job not found" />
        <p className="text-muted-foreground">This job isn’t on the radar. It may have been removed with its source.</p>
      </div>
    )
  }
  if (job.isPending) {
    return (
      <div className="space-y-4" aria-label="Loading the job">
        {back}
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  }
  if (job.isError) {
    return (
      <div className="space-y-4">
        {back}
        <div role="alert" className="flex items-center justify-between rounded-xl border bg-card p-4">
          <span className="text-bad">Could not load this job: the API did not answer.</span>
          <Button variant="outline" onClick={() => job.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    )
  }

  const j = job.data
  const original = safeUrl(j.applyUrl)
  return (
    <div className="space-y-4">
      {back}
      {j.closedAt && (
        <div role="status" className="rounded-xl border border-warn/30 bg-warn-bg p-4 text-sm">
          <b className="text-warn">This job is closed.</b> It disappeared from {j.company.name}’s job board on{' '}
          {formatDate(j.closedAt)}. Your status and notes are kept.
        </div>
      )}
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex gap-3">
          <div
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted font-heading text-xl"
          >
            {j.company.name[0]}
          </div>
          <div className="min-w-0 space-y-1">
            <PageTitle title={j.title} />
            <p className="text-sm text-muted-foreground">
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
                  <a href={original} target="_blank" rel="noreferrer" className="hover:underline">
                    Open original posting ↗
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {j.isNew && <Badge variant="ok">New in the last sync</Badge>}
          {j.closedAt && <Badge variant="bad">Closed {formatDate(j.closedAt)}</Badge>}
          {j.application?.appliedAt && <Badge variant="secondary">Applied {formatDate(j.application.appliedAt)}</Badge>}
        </div>
        <StatusButtons job={j} size="default" />
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <section className="space-y-2 rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">The posting</h2>
          {j.descriptionText ? (
            // Plain text from the board: paragraphs and lists kept by the
            // normalizer, shown as text, never as HTML
            <div className="text-sm leading-relaxed whitespace-pre-wrap">{j.descriptionText}</div>
          ) : (
            <p className="text-sm text-muted-foreground">The board sent no description for this job.</p>
          )}
          <p className="pt-2 text-xs text-faint">
            {j.source
              ? `via ${PROVIDER_NAME[j.source.provider]} · ${j.source.boardId} · `
              : 'Its source was deleted; kept because you marked it · '}
            last seen on the board {formatDate(j.lastSeenAt)}
          </p>
        </section>
        <NoteCard job={j} />
      </div>
    </div>
  )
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
    <section className="space-y-2 self-start rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">My notes</h2>
      <label htmlFor="note" className="text-sm text-muted-foreground">
        Private note for this application
      </label>
      <Textarea
        id="note"
        rows={6}
        maxLength={5000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={flush}
        placeholder="For example: ask about the share of time on site vs remote"
      />
      <p className="text-xs text-faint" aria-live="polite">
        {save.isPending ? 'Saving…' : save.isError ? '' : dirty ? 'Not saved yet' : saved ? 'Saved' : ''}
      </p>
      {save.isError && (
        <p role="alert" className="text-xs text-bad">
          Not saved: {save.error instanceof ApiError ? save.error.message : 'the API did not answer'}.{' '}
          <Button variant="link" size="xs" className="h-auto p-0" onClick={flush}>
            Try again
          </Button>
        </p>
      )}
    </section>
  )
}
