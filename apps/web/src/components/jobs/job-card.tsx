import { Link } from 'react-router'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { daysAgo, formatDate, safeUrl } from '@/lib/format'
import type { JobListItem } from '@/lib/jobs'
import { cn } from '@/lib/utils'

// The prototype's .card: 18px 20px padding, 12px gaps
export const CARD = 'flex flex-col gap-3 rounded-xl border bg-card px-5 py-[18px]'
// The prototype's .card.fit-low: closed jobs and the ones I skipped recede
export const CARD_LOW = 'border-mute-line bg-mute-bg'
// The prototype's .pill
export const PILL =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap'

// One job in the feed, as in the prototype minus what the AI adds later
// (fit score, verdict, summary, must-haves: M6)
export function JobCard({ job }: { job: JobListItem }) {
  const original = safeUrl(job.applyUrl)
  const posted = job.postedAt ? daysAgo(job.postedAt) : `found ${daysAgo(job.firstSeenAt)}`
  const low = job.closedAt || job.application?.status === 'not_interested'
  return (
    <article className={cn(CARD, job.isNew && !low && 'border-primary', low && CARD_LOW)}>
      <div className="flex items-start gap-3.5">
        <Logo name={job.company.name} />
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          {job.isNew && (
            <span className="text-[11px] font-bold tracking-[.05em] text-primary uppercase">New in the last sync</span>
          )}
          <Link
            to={`/feed/${job.id}`}
            className="text-base font-semibold text-foreground no-underline hover:text-primary hover:underline"
          >
            {job.title}
          </Link>
          <span className="text-muted-foreground">
            {[job.company.name, job.locationRaw, posted].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
      {/* Exceptions only, as in the prototype: a pill appears when something is off */}
      {job.closedAt && (
        <div className="flex flex-wrap gap-2">
          <span className={cn(PILL, 'bg-bad-bg text-bad')}>Closed {formatDate(job.closedAt)}</span>
        </div>
      )}
      {job.application?.note && (
        <p className="line-clamp-2 border-l-2 pl-3 text-[13px] text-muted-foreground">{job.application.note}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusButtons job={job} />
        {original && (
          <a href={original} target="_blank" rel="noreferrer" className="text-[12.5px] whitespace-nowrap text-primary">
            Original posting ↗
          </a>
        )}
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
