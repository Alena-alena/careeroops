import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, Target } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { InfoTip } from '@/components/info-tip'
import { SentWith, StatusButtons } from '@/components/jobs/status-buttons'
import { PageTitle } from '@/components/page-title'
import { AsksFor } from '@/components/jobs/asks-for'
import { HowYouFit } from '@/components/jobs/how-you-fit'
import { LetterCard } from '@/components/jobs/letter-card'
import { ResumeCard } from '@/components/jobs/resume-card'
import { MustHaves, MyVerdict, VerdictPill } from '@/components/jobs/verdict'
import { Applicants } from '@/components/jobs/applicants'
import { BelowMinPill, FitScore, LocationLine, RuleNote, SkillsRow } from '@/components/jobs/fit'
import { Logo } from '@/components/jobs/job-card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { daysAgo, formatDate, safeUrl, shortLocation } from '@/lib/format'
import { aggregatorOf, fetchJob, jobsKey, type FitVerdict, type JobDetail } from '@/lib/jobs'
import { fetchProfile, profileKey } from '@/lib/profile'
import { boardLabel, PROVIDER_NAME } from '@/lib/sources'
import { BTN, BTN_PLAIN, BTN_SM, CARD, CARD_LOW, INPUT, LINK_BTN, MAIN_BLEED_X, MAIN_PAD_X, PILL } from '@/lib/styles'
import { describeDiff, diffPosting } from '@/lib/posting-diff'
import { cn } from '@/lib/utils'

export function JobPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const id = Number(useParams().id)
  const valid = Number.isInteger(id) && id > 0
  // A posting that changed after I applied: the job whose current text I
  // asked for. Kept per job, since this page stays mounted from one job to
  // the next: another job opens on the version I applied to.
  const [currentFor, setCurrentFor] = useState<number | null>(null)
  const showCurrent = currentFor === id
  const job = useQuery({
    queryKey: [...jobsKey, id],
    queryFn: () => fetchJob(id),
    enabled: valid,
    // A 404 will not turn into a job by asking again
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  })
  // A link to a part of the job (Disagree… on a feed card goes to
  // #fit-title): scrolled to once the job has rendered
  const loaded = Boolean(job.data)
  useEffect(() => {
    if (!loaded || !location.hash) return
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ block: 'start' })
  }, [loaded, location.hash])
  // To name my country in the location pill, as the prototype's "Poland: fits"
  const profile = useQuery({ queryKey: profileKey, queryFn: fetchProfile })
  const countries = profile.data?.countries ?? []

  const back = (
    // The prototype's back link: accent, no underline
    <Link
      to="/feed"
      // The whole pill is the link, the arrow included, with room around it
      className="-mx-2 -my-1 inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1 font-medium text-primary no-underline hover:bg-accent"
      // Came here from the feed: one step back returns to it as it was, with
      // every Show more page still in the cache. A direct link (no history
      // in the app: key "default") opens the feed fresh.
      onClick={(e) => {
        if (location.key === 'default') return
        e.preventDefault()
        navigate(-1)
      }}
    >
      <ArrowLeft className="size-4" aria-hidden />
      Back to feed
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
        <Skeleton className="h-36 rounded-lg" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="h-40 rounded-lg" />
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
          <button type="button" onClick={() => job.refetch()} className={cn(BTN, BTN_PLAIN)}>
            Try again
          </button>
        </div>
      </Page>
    )
  }

  const j = job.data
  const original = safeUrl(j.applyUrl)
  const via = aggregatorOf(j)
  // The prototype: after a change, the page shows what I applied to, and the
  // banner says what changed. A closed job keeps its own banner instead.
  const applied = !j.closedAt ? j.appliedVersion : null
  const diff = applied ? diffPosting(applied, j) : null
  const shown = applied && !showCurrent ? applied : j
  return (
    <Page>
      {back}
      {j.duplicateOfId && (
        // A copy is reached only by an old link: the feed shows the original
        <div role="status" className="flex flex-col gap-0.5 rounded-lg bg-accent px-4 py-[11px]">
          <b className="font-semibold">The feed shows this job from the company’s own posting</b>
          <span>
            This is {aggregatorOf(j) ?? 'an aggregator'}’s copy. Your status and notes live on{' '}
            <Link to={`/feed/${j.duplicateOfId}`} className="text-primary">
              the company’s posting
            </Link>
            .
          </span>
        </div>
      )}
      {applied && diff && (
        // The prototype's banner, word for word where it can be: the "what
        // changed" sentence lists fields and paragraphs instead of the AI's
        // summary, which comes with the model (M6)
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2 rounded-lg bg-warn-bg px-4 py-[11px]"
        >
          <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
            <b className="text-warn">
              The posting changed{applied.changedAt && ` on ${formatDate(applied.changedAt)}`}, after you applied
            </b>
            <span>
              {showCurrent
                ? 'You’re seeing the current posting.'
                : `You’re seeing the version you applied to (saved ${formatDate(applied.savedAt)}).`}{' '}
              What changed: {describeDiff(diff)}.
            </span>
          </div>
          <div className="flex gap-2">
            <button type="button" className={cn(BTN_SM, BTN_PLAIN)} onClick={() => setCurrentFor(showCurrent ? null : id)}>
              {showCurrent ? 'Show what I applied to' : 'Show the current text'}
            </button>
            {original && (
              <a href={original} target="_blank" rel="noreferrer" className={cn(BTN_SM, BTN_PLAIN, 'no-underline')}>
                Open current posting ↗
              </a>
            )}
          </div>
        </div>
      )}
      {j.closedAt && (
        // The prototype's .banner.warn
        <div role="status" className="flex flex-col gap-0.5 rounded-lg bg-warn-bg px-4 py-[11px]">
          <b className="text-warn">This job is closed</b>
          <span>
            {/* The prototype's wording for a company board. An aggregator's
                job closes once it expired, or after 3 syncs in a row without it */}
            {via
              ? `${via} stopped listing it: it expired, or was missing from 3 syncs in a row (closed ${formatDate(j.closedAt)}).`
              : `It disappeared from ${j.company.name}’s job board on ${formatDate(j.closedAt)}.`}{' '}
            Your status and notes are kept.
          </span>
        </div>
      )}
      {/* While reading further down, the title and the link stay in view */}
      <StickyTitle watch="job-head" title={shown.title} company={j.company.name} verdict={j.fit?.verdict} stale={j.fit?.stale} original={original} via={via} />
      <section id="job-head" className={cn(CARD, j.closedAt && CARD_LOW)}>
        {/* The head: who and what on the left, the fit on the right, as on
            the feed card; the link to the original as a real button */}
        <div className="flex items-start gap-3.5">
          <Logo name={j.company.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {(j.isNew || j.closedAt || j.application?.appliedAt) && (
              <div className="flex flex-wrap gap-1.5">
                {j.isNew && <span className={cn(PILL, 'bg-accent text-primary')}>New in the last sync</span>}
                {j.closedAt && <span className={cn(PILL, 'bg-bad-bg text-bad')}>Closed {formatDate(j.closedAt)}</span>}
                {j.application?.appliedAt && (
                  <span className={cn(PILL, 'bg-ok-bg text-ok')}>Applied {formatDate(j.application.appliedAt)}</span>
                )}
              </div>
            )}
            {/* The link to the original right after the title: the one action
                used most, on the line it belongs to */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <PageTitle title={shown.title} />
              {original && <OpenLink href={original} via={via} />}
            </div>
            <span className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
              {/* A job site names the employer as the poster gave it: an
                  agency may post for a client the text names instead */}
              <span className="inline-flex items-center gap-1">
                {j.company.name}
                {via && (
                  <InfoTip label="About the company name">
                    The employer as {via} lists it. A recruiting agency sometimes posts for a client, and the posting
                    below may name that client instead.
                  </InfoTip>
                )}
              </span>
              {[shortLocation(shown.locationRaw), j.postedAt ? `posted ${daysAgo(j.postedAt)}` : `found ${daysAgo(j.firstSeenAt)}`]
                .filter(Boolean)
                .map((part) => (
                  <span key={part}>· {part}</span>
                ))}
              {j.applicants != null && (
                <span>
                  · <Applicants count={j.applicants} />
                </span>
              )}
            </span>
            {/* One job, one card: the aggregators that list it too */}
            {j.copies.some((copy) => safeUrl(copy.applyUrl)) && (
              <span className="flex flex-wrap gap-x-3 text-[13px]">
                {j.copies.map((copy) => {
                  const url = safeUrl(copy.applyUrl)
                  return url ? (
                    <a key={url} href={url} target="_blank" rel="noreferrer" className="whitespace-nowrap text-primary">
                      also on {PROVIDER_NAME[copy.provider]} ↗
                    </a>
                  ) : null
                })}
              </span>
            )}
          </div>
          {(j.match || j.fit) && (
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              {j.match && <FitScore match={j.match} verdict={j.fit?.verdict} />}
              {j.fit && <VerdictPill verdict={j.fit.verdict} stale={j.fit.stale} />}
              {j.fit?.myVerdict && <MyVerdict verdict={j.fit.myVerdict} />}
            </div>
          )}
        </div>
        {j.match && (
          <>
            {/* Location and role as one quiet line, coloured by whether they fit */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              {/* No countries in the profile: no location verdict to show */}
              <LocationLine job={shown === j ? j : { ...j, locationRaw: shown.locationRaw }} match={j.match} countries={countries} />
              {j.match.role && (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Target className="size-3.5" aria-hidden /> Target role: {j.match.role}
                </span>
              )}
              <RuleNote job={j} match={j.match} />
              <BelowMinPill match={j.match} />
            </div>
            {/* The summary itself is in How you fit below, with the rest */}
            {j.fit && <MustHaves fit={j.fit} />}
            <SkillsRow match={j.match} assessed={Boolean(j.fit)} />
          </>
        )}
      </section>

      {/* The prototype's .cols: the posting, and a 300px column for my notes */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
        <HowYouFit job={j} facts={profile.data?.facts ?? []} />
        {/* Keyed: its version and edit state belong to one job */}
        {profile.data && <ResumeCard key={j.id} job={j} facts={profile.data.facts} />}
        {profile.data && <LetterCard key={`letter-${j.id}`} job={j} facts={profile.data.facts} />}
        <AsksFor job={j} />
        <section className={CARD}>
          <div className="flex items-center gap-2">
            <h2 className="text-[17px]">The posting</h2>
            <InfoTip label="Where this posting comes from">
              {j.source
                ? `via ${PROVIDER_NAME[j.source.provider]} · ${boardLabel(j.source)} · `
                : 'Its source was deleted; kept because you marked it · '}
              last seen on the board {formatDate(j.lastSeenAt)}
            </InfoTip>
          </div>
          {/* Above the text, not under it: a posting is long, and this is
              what the banner points to */}
          {diff && (diff.removed.length > 0 || diff.added.length > 0) && (
            <details className="text-sm">
              <summary className="cursor-pointer text-foreground">What changed in the text</summary>
              <div className="mt-2 flex flex-col gap-2">
                {diff.removed.map((p) => (
                  <p key={`-${p}`} className="border-l-2 border-bad pl-3 whitespace-pre-wrap text-muted-foreground line-through">
                    {p}
                  </p>
                ))}
                {diff.added.map((p) => (
                  <p key={`+${p}`} className="border-l-2 border-ok pl-3 whitespace-pre-wrap text-foreground">
                    {p}
                  </p>
                ))}
              </div>
            </details>
          )}
          {/* A long list of allowed countries (an aggregator's remote job):
              the header shows the count, the whole list is here, open, at the
              top of the posting in a muted box, apart from its text */}
          {/* Only when the AI's reading names no places: otherwise What the
              job asks for names them, and the list would show twice */}
          {!(j.reading?.data.allowed_countries.length || j.reading?.data.allowed_regions.length) &&
            j.locationRaw &&
            shortLocation(j.locationRaw) !== j.locationRaw && (
            <section
              aria-labelledby="work-from-title"
              className="flex flex-col gap-1 rounded-[9px] bg-muted px-3.5 py-2.5 text-sm"
            >
              <h3 id="work-from-title" className="font-sans font-semibold tracking-normal text-foreground">{shortLocation(j.locationRaw)}: where you can work from</h3>
              <p className="text-muted-foreground">{j.locationRaw.split(' · ')[1]}</p>
            </section>
          )}
          {shown.descriptionText ? (
            // Plain text from the board: paragraphs and lists kept by the
            // normalizer, shown as text, never as HTML
            <div className="text-[14px] leading-relaxed whitespace-pre-wrap text-foreground">{shown.descriptionText}</div>
          ) : (
            <p className="text-muted-foreground">The board sent no description for this job.</p>
          )}
        </section>
        </div>
        {/* The side column: what I do about this job, in view while the
            posting and the AI's sections scroll (below the sticky title) */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-[76px]">
          <section className={CARD} aria-labelledby="application-title">
            <h2 id="application-title" className="text-[17px]">
              Your application
            </h2>
            <StatusButtons job={j} size="md" />
            <SentWith job={j} />
            <a href="#resume-title" className="text-[13px] text-primary">
              Resume for this job ↓
            </a>
          </section>
          <NoteCard job={j} />
        </aside>
      </div>
    </Page>
  )
}

// The prototype's .main: 18px between blocks
// The original posting, as a button: the action used most on this page
function OpenLink({ href, via }: { href: string; via: string | null }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(BTN, BTN_SM, 'shrink-0 gap-1.5 border-primary bg-card font-semibold text-primary no-underline hover:bg-accent')}
    >
      <ExternalLink className="size-3.5" aria-hidden />
      {via ? `Open on ${via}` : 'Open the original'}
    </a>
  )
}

// A bar pinned to the top once the job's head has scrolled away: the title,
// the verdict and the link, so a long posting never loses them. It takes no
// room in the page (an h-0 sticky holder), so nothing jumps when it shows
function StickyTitle({
  watch,
  title,
  company,
  verdict,
  stale,
  original,
  via,
}: {
  watch: string
  title: string
  company: string
  verdict: FitVerdict | undefined
  stale: boolean | undefined
  original: string | null
  via: string | null
}) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const head = document.getElementById(watch)
    if (!head) return
    const seen = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting), { threshold: 0 })
    seen.observe(head)
    return () => seen.disconnect()
  }, [watch])
  return (
    <div className="sticky top-0 z-20 -mb-[18px] h-0">
      <div
        // Hidden, it is out of reach too: no Tab stop on an invisible link
        inert={!shown}
        className={cn(
          'absolute inset-x-0 top-0 flex items-center gap-3 border-b bg-card/95 py-2.5 shadow-sm backdrop-blur transition-[opacity,translate] duration-150',
          MAIN_BLEED_X,
          MAIN_PAD_X,
          shown ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0',
        )}
      >
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <b className="truncate font-heading text-[16px]">{title}</b>
          <span className="hidden shrink-0 text-[13px] text-muted-foreground sm:inline">{company}</span>
        </div>
        {verdict && <VerdictPill verdict={verdict} stale={stale} />}
        {original && <OpenLink href={original} via={via} />}
      </div>
    </div>
  )
}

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
        className={cn(INPUT, 'min-h-[70px] w-full resize-y')}
        maxLength={5000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={flush}
        placeholder="For example: ask about the share of time on site vs remote"
      />
      {/* min-h: the line is kept while empty, so the card doesn't grow and
          shrink as you type and it saves */}
      <p className="-mt-1.5 min-h-[1lh] text-[12.5px] text-faint" aria-live="polite">
        {save.isPending ? 'Saving…' : save.isError ? '' : dirty ? 'Not saved yet' : saved ? 'Saved' : ''}
      </p>
      {save.isError && (
        <p role="alert" className="text-xs text-bad">
          Not saved: {save.error instanceof ApiError ? save.error.message : 'the API did not answer'}.{' '}
          <button type="button" className={LINK_BTN} onClick={flush}>
            Try again
          </button>
        </p>
      )}
    </section>
  )
}
