import { Button } from '@/components/ui/button'
import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { STATUSES, type JobListItem } from '@/lib/jobs'

// The four statuses as toggle buttons: pressing the current one clears it.
// The note is sent as it is, since PUT replaces both fields.
export function StatusButtons({ job, size = 'sm' }: { job: JobListItem; size?: 'sm' | 'default' }) {
  const save = useSaveApplication()
  const current = job.application?.status ?? null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {STATUSES.map(([value, label]) => {
        const on = current === value
        return (
          <Button
            key={value}
            size={size}
            variant={on ? 'default' : 'outline'}
            aria-pressed={on}
            // One change at a time per job: a second click while the first is
            // saving could land in the wrong order
            disabled={save.isPending}
            onClick={() =>
              save.mutate({ jobId: job.id, status: on ? null : value, note: job.application?.note ?? null })
            }
          >
            {label}
          </Button>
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
