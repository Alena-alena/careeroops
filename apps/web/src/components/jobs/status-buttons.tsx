import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { STATUSES, type JobListItem } from '@/lib/jobs'
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM } from '@/lib/styles'
import { cn } from '@/lib/utils'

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
            // The prototype's .btn (.btn.sm on cards), filled when current
            className={cn(size === 'sm' ? BTN_SM : BTN, on ? BTN_ON : BTN_PLAIN)}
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
