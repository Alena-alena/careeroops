import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import type { Cv } from '@/lib/cvs'
import { analyseCv, analyseError, estimateCv, suggestionsKey, usd } from '@/lib/suggestions'

// Reading a CV with AI, the cost first: the dialog opens on what the call
// would cost and where the month's budget stands, and only the second
// click spends. The result goes to the review list below the CVs.
export function AnalyseCvDialog({ cv, onClose }: { cv: Cv; onClose: () => void }) {
  const queryClient = useQueryClient()
  const estimate = useQuery({
    queryKey: ['profile', 'cvs', cv.id, 'estimate'],
    queryFn: () => estimateCv(cv.id),
    // Each opening asks again: the budget moves
    gcTime: 0,
    retry: false,
  })
  // A read still running from a dialog closed meanwhile: a second click
  // would pay for the same CV again
  const running = useIsMutating({ mutationKey: ['analyse', cv.id] }) > 0
  const analyse = useMutation({
    mutationKey: ['analyse', cv.id],
    mutationFn: () => analyseCv(cv.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: suggestionsKey }),
  })

  const e = estimate.data
  const left = e ? e.budgetUsd - e.spentThisMonthUsd : 0
  const done = analyse.data

  return (
    <Modal
      title={done ? 'Your CV is read' : 'Read this CV with AI?'}
      onClose={onClose}
      actions={
        done ? (
          <Button onClick={onClose}>Review suggestions</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={analyse.isPending}>
              Cancel
            </Button>
            <Button disabled={!e || running || left <= 0} onClick={() => analyse.mutate()}>
              <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Reading…</>, 'Read the CV']}>
                {analyse.isPending && <Loader2 className="animate-spin" aria-hidden />}
                {analyse.isPending ? 'Reading…' : 'Read the CV'}
              </StableLabel>
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            {done.added.length ? (
              <>
                <b className="font-semibold">
                  {done.added.length} {done.added.length === 1 ? 'suggestion' : 'suggestions'}
                </b>{' '}
                to review below. Nothing is in your profile until you accept it.
              </>
            ) : (
              'Nothing new: everything this CV says is in your profile or was suggested before.'
            )}
          </p>
          {(done.inProfile > 0 || done.suggestedBefore > 0) && (
            <p className="text-muted-foreground">
              Left out: {done.inProfile} already in your profile, {done.suggestedBefore} suggested before.
            </p>
          )}
          <p className="text-[12.5px] text-faint">
            Cost {usd(done.costUsd)} · this month {usd(done.spentThisMonthUsd)} of {usd(done.budgetUsd)}
          </p>
        </div>
      ) : estimate.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Checking {cv.filename}…
        </p>
      ) : estimate.isError ? (
        <p role="alert" className="text-sm text-bad">
          {analyseError(estimate.error)}
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            The AI reads <b className="font-semibold">{cv.filename}</b> ({e!.pages} {e!.pages === 1 ? 'page' : 'pages'}) and
            suggests facts, skills and target roles your profile doesn’t have yet. You check each one: nothing changes
            in your profile until you accept it.
          </p>
          <p>
            Costs about <b className="font-semibold tabular-nums">{usd(e!.estimatedCostUsd)}</b>
            <span className="text-muted-foreground"> at most</span>. This month:{' '}
            <span className="tabular-nums">
              {usd(e!.spentThisMonthUsd)} of {usd(e!.budgetUsd)}
            </span>
            .
          </p>
          {left <= 0 && (
            <p role="alert" className="text-bad">
              This month’s AI budget is spent. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.
            </p>
          )}
          {running && (
            <p role="status" className="text-muted-foreground">
              {analyse.isPending
                ? 'Reading takes about 10–20 seconds.'
                : 'This CV is being read already: its suggestions appear below when it’s done.'}
            </p>
          )}
          {analyse.isError && (
            <p role="alert" className="text-bad">
              {analyseError(analyse.error)}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
