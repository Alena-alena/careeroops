import { Link } from 'react-router'
import { BelowMinPill, FitScore, LocationPill, PayLine, RuleNote, SkillsRow } from '@/components/jobs/fit'
import { RateVerdict } from '@/components/jobs/rate-verdict'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { AiSummary, MustHaves, VerdictPill } from '@/components/jobs/verdict'
import { verdictTone } from '@/lib/verdict-tone'
import { daysAgo, formatDate, safeUrl, shortLocation } from '@/lib/format'
import { aggregatorOf, type JobListItem } from '@/lib/jobs'
import { Applicants } from '@/components/jobs/applicants'
import { PROVIDER_NAME } from '@/lib/sources'
import { CARD, CARD_LOW, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// One job in the feed, as in the prototype: the fit score, location label
// and skills counted by code, and from M7 the AI verdict, its summary and
// the must-haves it found, which tint the card.
export function JobCard({ job }: { job: JobListItem }) {
  const original = safeUrl(job.applyUrl)
  // An aggregator's terms: name it as the source, next to its link
  const via = aggregatorOf(job)
  const posted = job.postedAt ? daysAgo(job.postedAt) : `found ${daysAgo(job.firstSeenAt)}`
  const match = job.match
  const fit = job.fit ?? null
  // My verdict, where I gave one, outranks the AI's
  const verdict = fit?.myVerdict ?? fit?.verdict
  const tone = low(job) ? {} : verdictTone(verdict)
  const recede = low(job)
  return (
    <article
      className={cn(CARD, job.isNew && !recede && 'border-primary', recede && CARD_LOW)}
      style={recede ? undefined : tone.style}
    >
      <div className="flex items-start gap-3.5">
        <Logo name={job.company.name} />
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          {job.isNew && (
            // The same tag the job page shows. Not in the top-right corner:
            // that is the fit score's place
            <span className={cn(PILL, 'mb-0.5 self-start bg-accent text-primary')}>New in the last sync</span>
          )}
          <Link
            to={`/feed/${job.id}`}
            // self-start: only the words are the link, not the empty row after them
            className="self-start text-base font-semibold text-foreground no-underline hover:text-primary hover:underline"
          >
            {job.title}
          </Link>
          {/* A size under the title, so the title leads */}
          <span className="text-[13px] text-muted-foreground" title={formatDate(job.postedAt ?? job.firstSeenAt)}>
            {[job.company.name, shortLocation(job.locationRaw), posted].filter(Boolean).join(' · ')}
            {job.applicants != null && (
              <>
                {' · '}
                <Applicants count={job.applicants} />
              </>
            )}
          </span>
        </div>
        {/* The prototype's .scorebox */}
        {(match || fit) && (
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {match && <FitScore match={match} verdict={verdict} />}
            {/* One verdict: mine where I disagreed with the AI (its own in
                the tooltip), else the AI's. Two or three pills stacked
                here squeezed the title */}
            {fit &&
              (fit.myVerdict ? (
                <VerdictPill verdict={fit.myVerdict} ai={fit.verdict} />
              ) : (
                <VerdictPill verdict={fit.verdict} stale={fit.stale} />
              ))}
          </div>
        )}
      </div>
      {/* Exceptions only, as in the prototype: a pill appears when something is off */}
      {/* The exceptions as pills on one line: closed, a location that is
          off or unclear, a role that is none of mine, pay below my minimum */}
      {(job.closedAt || (match && (match.location === 'unclear' || match.location === 'no' || match.filteredBy === 'role' || match.belowMin))) && (
        <div className="flex flex-wrap gap-2">
          {job.closedAt && <span className={cn(PILL, 'bg-bad-bg text-bad')}>Closed {formatDate(job.closedAt)}</span>}
          {match && <LocationPill match={match} />}
          {match && <RuleNote job={job} match={match} />}
          {match && <BelowMinPill match={match} />}
        </div>
      )}
      {match?.salary && <PayLine match={match} />}
      {fit && <AiSummary fit={fit} />}
      {/* The count and the one-click rating on one line */}
      {fit && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <MustHaves fit={fit} />
          <RateVerdict jobId={job.id} fit={fit} />
        </div>
      )}
      {match && <SkillsRow match={match} assessed={Boolean(fit)} shown={5} />}
      {job.application?.note && (
        <p className="line-clamp-2 border-l-2 pl-3 text-[13px] text-muted-foreground">{job.application.note}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusButtons job={job} />
        {/* The prototype's "via Greenhouse · Original posting ↗". An
            aggregator's link is its job page there, so it is one link,
            "via Himalayas ↗": the attribution its terms ask for */}
        <span className="text-[12.5px] whitespace-nowrap text-faint">
          {via ? (
            original && (
              <a href={original} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center text-primary">
                via {via} ↗
              </a>
            )
          ) : (
            <>
              {job.provider && `via ${PROVIDER_NAME[job.provider]}`}
              {job.provider && original && ' · '}
              {original && (
                <a href={original} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center text-primary">
                  Original posting ↗
                </a>
              )}
            </>
          )}
        </span>
      </div>
    </article>
  )
}

// Closed or set aside by me: the card recedes whatever the AI says. One a
// rule set aside keeps its verdict's colour when it has one (its note says
// why it's set aside), and recedes only without one
const low = (job: JobListItem) =>
  Boolean(job.closedAt || job.application?.status === 'not_interested' || (job.match?.filteredBy && !job.fit))

// The prototype's .logo: the company's first letter on the soft accent
export function Logo({ name }: { name: string }) {
  return (
    <div
      aria-hidden
      className="grid size-10 shrink-0 place-items-center rounded-[9px] bg-accent font-heading text-[17px] font-bold text-primary"
    >
      {name[0]}
    </div>
  )
}
