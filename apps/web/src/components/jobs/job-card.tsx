import { Link } from 'react-router'
import { StatusButtons } from '@/components/jobs/status-buttons'
import { Badge } from '@/components/ui/badge'
import { daysAgo, formatDate, safeUrl } from '@/lib/format'
import type { JobListItem } from '@/lib/jobs'
import { cn } from '@/lib/utils'

// One job in the feed, as in the prototype minus what the AI adds later
// (fit score, verdict, summary, must-haves: M6)
export function JobCard({ job }: { job: JobListItem }) {
  const original = safeUrl(job.applyUrl)
  const posted = job.postedAt ? `posted ${daysAgo(job.postedAt)}` : `found ${daysAgo(job.firstSeenAt)}`
  return (
    <article
      className={cn(
        'space-y-3 rounded-xl border bg-card p-4',
        // Closed jobs and the ones I skipped recede, as in the prototype
        (job.closedAt || job.application?.status === 'not_interested') && 'opacity-65',
      )}
    >
      <div className="flex gap-3">
        <div
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted font-heading text-lg"
        >
          {job.company.name[0]}
        </div>
        <div className="min-w-0 space-y-0.5">
          {job.isNew && <span className="text-xs font-medium text-ok">New in the last sync</span>}
          <Link to={`/feed/${job.id}`} className="block font-heading text-lg leading-snug hover:underline">
            {job.title}
          </Link>
          <p className="text-sm text-muted-foreground">
            {[job.company.name, job.locationRaw, posted].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {job.closedAt && (
        <div>
          <Badge variant="bad">Closed {formatDate(job.closedAt)}</Badge>
        </div>
      )}
      {job.application?.note && (
        <p className="line-clamp-2 border-l-2 pl-3 text-sm text-muted-foreground">{job.application.note}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusButtons job={job} />
        {original && (
          <a href={original} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:underline">
            Original posting ↗
          </a>
        )}
      </div>
    </article>
  )
}
