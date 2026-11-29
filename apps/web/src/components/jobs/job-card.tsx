import { Link } from 'react-router'
import { BelowMinPill, FitScore, LocationPill, PayLine, RuleNote, SkillsRow } from '@/components/jobs/fit'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { daysAgo, formatDate, safeUrl, shortLocation } from '@/lib/format'
import { aggregatorOf, type JobListItem } from '@/lib/jobs'
import { PROVIDER_NAME } from '@/lib/sources'
import { CARD, CARD_LOW, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// One job in the feed, as in the prototype minus what the AI adds later
// (verdict, summary: M6). The fit score, location label and skills are
// counted by code.
export function JobCard({ job }: { job: JobListItem }) {
  const original = safeUrl(job.applyUrl)
  // An aggregator's terms: name it as the source, next to its link
  const via = aggregatorOf(job)
  const posted = job.postedAt ? daysAgo(job.postedAt) : `found ${daysAgo(job.firstSeenAt)}`
  const match = job.match
  const low = job.closedAt || job.application?.status === 'not_interested' || match?.filteredBy
  return (
    <article className={cn(CARD, job.isNew && !low && 'border-primary', low && CARD_LOW)}>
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
            className="text-base font-semibold text-foreground no-underline hover:text-primary hover:underline"
          >
            {job.title}
          </Link>
          {/* A size under the title, so the title leads */}
          <span className="text-[13px] text-muted-foreground">
            {[job.company.name, shortLocation(job.locationRaw), posted].filter(Boolean).join(' · ')}
          </span>
        </div>
        {/* The prototype's .scorebox */}
        {match && (
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <FitScore match={match} />
          </div>
        )}
      </div>
      {/* Exceptions only, as in the prototype: a pill appears when something is off */}
      {/* A location that doesn't fit always comes with the location rule's
          note, which says so: the pill is for an unclear one */}
      {(job.closedAt || match?.location === 'unclear' || match?.belowMin) && (
        <div className="flex flex-wrap gap-2">
          {job.closedAt && <span className={cn(PILL, 'bg-bad-bg text-bad')}>Closed {formatDate(job.closedAt)}</span>}
          {match?.location === 'unclear' && <LocationPill match={match} />}
          {match && <BelowMinPill match={match} />}
        </div>
      )}
      {match?.salary && <PayLine match={match} />}
      {match && <RuleNote job={job} match={match} />}
      {match && <SkillsRow match={match} />}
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
              <a href={original} target="_blank" rel="noreferrer" className="text-primary">
                via {via} ↗
              </a>
            )
          ) : (
            <>
              {job.provider && `via ${PROVIDER_NAME[job.provider]}`}
              {job.provider && original && ' · '}
              {original && (
                <a href={original} target="_blank" rel="noreferrer" className="text-primary">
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
