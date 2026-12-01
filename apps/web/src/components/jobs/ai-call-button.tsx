import { useState } from 'react'
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import type { FitEstimate } from '@/lib/jobs'
import { usd } from '@/lib/suggestions'
import { AI_BTN, BTN, BTN_SM, LINK_BTN } from '@/lib/styles'
import { cn } from '@/lib/utils'

// A button that calls the model: one click shows what the call would cost
// and the month's budget, a second one runs it. Nothing that costs money
// runs on a single click. Used by How you fit (Assess) and the resume
// (Write a resume), so both look and behave the same.
export function AiCallButton<T>({
  id,
  label,
  run,
  runningLabel,
  quiet,
  estimate,
  call,
  onSettled,
  onSuccess,
  errorText,
}: {
  // Names the call for the cache and for "is one running already": a
  // second click while one runs would pay twice
  id: readonly unknown[]
  label: string
  // The confirm button's word ("Assess", "Write")
  run: string
  runningLabel: string
  quiet?: boolean
  estimate: () => Promise<FitEstimate>
  call: () => Promise<T>
  onSettled?: () => unknown
  onSuccess?: (result: T) => unknown
  errorText: (err: unknown) => string
}) {
  const [asking, setAsking] = useState(false)
  const cost = useQuery({
    // Not under the job's key: refreshing the job after the call must not
    // ask for a new estimate
    queryKey: ['estimate', ...id],
    queryFn: estimate,
    enabled: asking,
    gcTime: 0,
    retry: false,
  })
  const running = useIsMutating({ mutationKey: id }) > 0
  const mutation = useMutation({
    mutationKey: id,
    mutationFn: call,
    onSettled,
    onSuccess: (result) => {
      setAsking(false)
      return onSuccess?.(result)
    },
  })

  if (!asking) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(quiet ? cn(BTN, BTN_SM) : cn(BTN, AI_BTN), 'inline-flex items-center gap-1.5 self-start')}
          disabled={running}
          onClick={() => setAsking(true)}
        >
          {/* The AI's mark on every action that calls the model */}
          <Sparkles className="size-3.5" aria-hidden />
          {running ? runningLabel : label}
        </button>
        {mutation.isError && (
          <span role="alert" className="text-sm text-bad">
            {errorText(mutation.error)}
          </span>
        )}
      </div>
    )
  }
  const e = cost.data
  const left = e ? e.budgetUsd - e.spentThisMonthUsd : 0
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border bg-card px-4 py-3 text-sm">
      {cost.isPending ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the cost…
        </p>
      ) : cost.isError ? (
        <p role="alert" className="text-bad">
          {errorText(cost.error)}
        </p>
      ) : (
        <p>
          One model call: about <b className="font-semibold tabular-nums">{usd(e!.estimatedCostUsd)}</b>
          <span className="text-muted-foreground"> at most</span>. This month:{' '}
          <span className="tabular-nums">
            {usd(e!.spentThisMonthUsd)} of {usd(e!.budgetUsd)}
          </span>{' '}
          {/* The month's total moves with the background work too: reading
              and assessing new jobs after each sync. The AI quality page
              says what each day went on */}
          <Link to="/quality#cost" className="text-primary">
            what it went on
          </Link>
          .
        </p>
      )}
      {e && left <= 0 && (
        <p role="alert" className="text-bad">
          This month’s AI budget is spent. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.
        </p>
      )}
      {mutation.isError && (
        <p role="alert" className="text-bad">
          {errorText(mutation.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(BTN, AI_BTN)}
          disabled={!e || left <= 0 || running}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {runningLabel}
            </span>
          ) : (
            run
          )}
        </button>
        <button type="button" className={LINK_BTN} disabled={mutation.isPending} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
