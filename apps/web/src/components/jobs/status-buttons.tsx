import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { STATUSES, type JobListItem } from '@/lib/jobs'
import { cn } from '@/lib/utils'

// The prototype's .btn (and .btn.sm on cards): a bordered surface button,
// filled with the accent when it is the current status
const BUTTON = {
  sm: 'rounded-[9px] px-2.5 py-[5px] text-[12.5px]',
  md: 'rounded-[9px] px-3.5 py-[7px] text-[13.5px]',
}

// The four statuses as toggle buttons: pressing the current one clears it
export function StatusButtons({ job, size = 'sm' }: { job: JobListItem; size?: 'sm' | 'md' }) {
  const save = useSaveApplication(job.id)
  const current = job.application?.status ?? null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATUSES.map(([value, label]) => {
        const on = current === value
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            // The saves of a job queue up in order anyway (see
            // useSaveApplication); disabling just shows one is on its way
            disabled={save.isPending}
            onClick={() => save.mutate({ status: on ? null : value })}
            className={cn(
              BUTTON[size],
              'border whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground hover:border-faint',
            )}
          >
            {label}
          </button>
        )
      })}
      {save.isError && (
        <span role="alert" className="text-xs text-bad">
          Not saved: {save.error instanceof ApiError ? save.error.message : 'the API did not answer'}
        </span>
      )}
    </div>
  )
}
