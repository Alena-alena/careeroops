import { VERDICT_HELP, type FitSummary, type FitVerdict } from '@/lib/jobs'
import { PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// What the AI says about a job's fit (M7): the verdict pill, the summary
// block and the must-haves line. Shared by the feed card and the job page.

const VERDICT_NAME: Record<FitVerdict, string> = { ready: 'Ready', stretch: 'Stretch', not_yet: 'Not yet' }

const VERDICT_TONE: Record<FitVerdict, string> = {
  ready: 'bg-ok-bg text-ok',
  stretch: 'bg-warn-bg text-warn',
  not_yet: 'bg-bad-bg text-bad',
}

// The prototype's verdict pill, its meaning in the tooltip
export function VerdictPill({ verdict, stale }: { verdict: FitVerdict; stale?: boolean }) {
  return (
    <span
      title={VERDICT_HELP[verdict] + (stale ? ' Made before your profile or the job last changed.' : '')}
      className={cn(PILL, VERDICT_TONE[verdict], stale && 'opacity-70')}
    >
      {VERDICT_NAME[verdict]}
      {stale && <span className="font-normal">· outdated</span>}
    </span>
  )
}

// My own verdict where I disagreed with the AI's, next to it
export function MyVerdict({ verdict }: { verdict: FitVerdict }) {
  return (
    <span className={cn(PILL, 'border border-dashed bg-transparent text-muted-foreground')} title="Your verdict: you disagreed with the AI">
      You: {VERDICT_NAME[verdict]}
    </span>
  )
}

// The prototype's .aimark: the small uppercase label of AI-made content
export function AiMark({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-[5px] text-[11px] font-bold tracking-[.05em] whitespace-nowrap text-ai uppercase">
      <Spark /> {children}
    </span>
  )
}

// The prototype's .aisum: the verdict's one-paragraph reason
export function AiSummary({ fit }: { fit: FitSummary }) {
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border border-ai-line bg-linear-120 from-ai-bg to-card to-90% px-[13px] py-2.5">
      <AiMark>AI summary</AiMark>
      <p className="text-foreground">{fit.summary}</p>
      {fit.stale && (
        <p className="text-[12.5px] text-faint">
          Your profile or the posting changed after this assessment; open the job to assess it again.
        </p>
      )}
    </div>
  )
}

// "3 of 5 must-haves · Main gap: GraphQL"
export function MustHaves({ fit }: { fit: FitSummary }) {
  if (!fit.mustTotal) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-muted-foreground">
      <span>
        <b className="text-foreground tabular-nums">
          {fit.mustMet} of {fit.mustTotal}
        </b>{' '}
        must-haves{fit.mainGap ? '' : ' · no gaps'}
      </span>
      {fit.mainGap && (
        <span className={cn(PILL, 'bg-warn-bg text-warn')} title="The first must-have the AI found missing (or only partly there)">
          Main gap: {fit.mainGap}
        </span>
      )}
    </div>
  )
}

function Spark() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z" />
      <path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" />
    </svg>
  )
}
