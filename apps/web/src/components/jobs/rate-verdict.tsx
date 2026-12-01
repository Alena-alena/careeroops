import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2 } from 'lucide-react'
import { Link } from 'react-router'
import { ApiError } from '@/lib/api'
import { jobsKey, saveFeedback, type FitSummary } from '@/lib/jobs'
import { BTN_PLAIN, BTN_SM } from '@/lib/styles'
import { cn } from '@/lib/utils'

// Rating a verdict from the feed: Agree in one click; Disagree opens the
// job, where I pick my verdict and say why. Ratings are how the AI is
// measured (the AI quality page), so they should cost a click, not a visit
export function RateVerdict({ jobId, fit }: { jobId: number; fit: FitSummary }) {
  const queryClient = useQueryClient()
  const agree = useMutation({
    mutationFn: () => saveFeedback(fit.id!, { agree: true, comment: null }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobsKey }),
  })
  // An older API sends no id. An outdated verdict is rated too, as on the
  // job page: the eval assesses every rated job again with my profile now
  if (fit.id === undefined) return null
  if (fit.rated) {
    // A disagreement shows as "You: Ready" next to the verdict already
    return fit.myVerdict ? null : (
      <span className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground">
        <Check className="size-3.5 text-ok" aria-hidden /> You agreed with this verdict
      </span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
      Does this verdict match yours?
      <button
        type="button"
        className={cn(BTN_SM, BTN_PLAIN, 'gap-1.5')}
        disabled={agree.isPending}
        onClick={() => agree.mutate()}
      >
        {agree.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
        Agree
      </button>
      <Link to={`/feed/${jobId}#fit-title`} className={cn(BTN_SM, BTN_PLAIN, 'no-underline')}>
        Disagree…
      </Link>
      {agree.isError && (
        <span role="alert" className="text-bad">
          {agree.error instanceof ApiError ? agree.error.message : 'Could not reach the API'}
        </span>
      )}
    </div>
  )
}
