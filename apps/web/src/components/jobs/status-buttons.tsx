import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useSaveApplication } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { cvsKey, fetchCvs, type Cv } from '@/lib/cvs'
import { formatDate } from '@/lib/format'
import { STATUSES, type JobListItem } from '@/lib/jobs'
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM, LINK_BTN } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The four statuses as toggle buttons: pressing the current one clears it.
// Marking Applied asks which CV was sent, when there are CVs to pick from.
export function StatusButtons({ job, size = 'sm' }: { job: JobListItem; size?: 'sm' | 'md' }) {
  const queryClient = useQueryClient()
  const save = useSaveApplication(job.id)
  const current = job.application?.status ?? null
  // The question while it is open: the status being set and the CVs
  const [asking, setAsking] = useState<{ status: 'applied' | 'interview'; cvs: Cv[] } | null>(null)
  // The CV list on its way after a click
  const [loading, setLoading] = useState(false)

  // Applied, or Interview with no CV noted yet (applied outside the app),
  // asks which CV was sent
  const markSent = async (status: 'applied' | 'interview') => {
    setLoading(true)
    // Read when the button is pressed, not by every card in the feed. A
    // failed read doesn't stop the mark: it is saved without a CV.
    const cvs = await queryClient.fetchQuery({ queryKey: cvsKey, queryFn: fetchCvs, staleTime: 60_000 }).catch(() => [])
    setLoading(false)
    if (cvs.length) setAsking({ status, cvs })
    else save.mutate({ status })
  }
  const asks = (value: string, on: boolean) =>
    !on && (value === 'applied' || (value === 'interview' && job.application?.cvId == null))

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
            disabled={save.isPending || loading}
            onClick={() =>
              asks(value, on)
                ? void markSent(value as 'applied' | 'interview')
                : save.mutate({ status: on ? null : value })
            }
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
      {asking && (
        <CvQuestion
          title="Which CV did you send?"
          cvs={asking.cvs}
          current={job.application?.cvId ?? null}
          saveLabel={asking.status === 'applied' ? 'Mark applied' : 'Mark interview'}
          onClose={() => setAsking(null)}
          onSave={(cvId) => {
            save.mutate({ status: asking.status, cvId })
            setAsking(null)
          }}
        />
      )}
    </div>
  )
}

// The CV an application was sent with, on the job page, and a way to set
// or change it
export function SentWith({ job }: { job: JobListItem }) {
  const save = useSaveApplication(job.id)
  const cvs = useQuery({ queryKey: cvsKey, queryFn: fetchCvs })
  const [open, setOpen] = useState(false)
  const application = job.application
  // Only once applied (or at the interview), and only when there are CVs to
  // name
  const sent = application?.appliedAt || application?.status === 'applied' || application?.status === 'interview'
  if (!application || !sent || !cvs.data?.length) return null
  const cv = cvs.data.find((c) => c.id === application.cvId)
  return (
    <p className="text-sm text-muted-foreground">
      {cv ? (
        <>
          Sent with <b className="font-semibold text-foreground">{cv.filename}</b>.{' '}
        </>
      ) : (
        'No CV noted for this application. '
      )}
      <button type="button" className={LINK_BTN} onClick={() => setOpen(true)} disabled={save.isPending}>
        {cv ? 'Change' : 'Say which CV'}
      </button>
      {open && (
        <CvQuestion
          title="Which CV did you send?"
          cvs={cvs.data}
          current={application.cvId}
          saveLabel="Save"
          onClose={() => setOpen(false)}
          onSave={(cvId) => {
            save.mutate({ cvId })
            setOpen(false)
          }}
        />
      )}
    </p>
  )
}

function CvQuestion({
  title,
  cvs,
  current,
  saveLabel,
  onClose,
  onSave,
}: {
  title: string
  cvs: Cv[]
  current: number | null
  saveLabel: string
  onClose: () => void
  onSave: (cvId: number | null) => void
}) {
  // The one already noted, else the newest
  const [picked, setPicked] = useState<number | null>(current ?? cvs[0].id)
  return (
    <Modal
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(picked)}>{saveLabel}</Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">CV</legend>
        {[...cvs.map((cv) => ({ id: cv.id as number | null, name: cv.filename, hint: `uploaded ${formatDate(cv.uploadedAt)}` })), { id: null, name: 'I won’t say', hint: 'no CV is noted' }].map((option) => (
          <label
            key={option.id ?? 'none'}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm',
              picked === option.id && 'border-primary bg-accent',
            )}
          >
            <input type="radio" name="cv" className="mt-1 accent-primary" checked={picked === option.id} onChange={() => setPicked(option.id)} />
            <span className="flex min-w-0 flex-col">
              <b className="truncate font-semibold">{option.name}</b>
              <span className="text-xs text-faint">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-faint">So you know later which version this company has. It can be changed on the job page.</p>
    </Modal>
  )
}
