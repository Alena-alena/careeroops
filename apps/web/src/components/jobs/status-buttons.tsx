import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useSaveApplication, type SentDoc } from '@/hooks/use-save-application'
import { ApiError } from '@/lib/api'
import { cvsKey, fetchCvs, type Cv } from '@/lib/cvs'
import { formatDate } from '@/lib/format'
import { STATUSES, type JobListItem } from '@/lib/jobs'
import { fetchResumes, resumesKey, type ResumeVersion } from '@/lib/resumes'
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM, LINK_BTN } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The four statuses as toggle buttons: pressing the current one clears it.
// Marking Applied asks what was sent (a resume tailored to the job or a
// CV), when there is anything to pick from.
export function StatusButtons({ job, size = 'sm' }: { job: JobListItem; size?: 'sm' | 'md' }) {
  const queryClient = useQueryClient()
  const save = useSaveApplication(job.id)
  const current = job.application?.status ?? null
  // The question while it is open: the status being set, the CVs and the
  // job's resume versions
  const [asking, setAsking] = useState<{ status: 'applied' | 'interview'; cvs: Cv[]; resumes: ResumeVersion[] } | null>(
    null,
  )
  // The CV list on its way after a click
  const [loading, setLoading] = useState(false)

  // Applied, or Interview with nothing noted yet (applied outside the app),
  // asks what was sent
  const markSent = async (status: 'applied' | 'interview') => {
    setLoading(true)
    // Read when the button is pressed, not by every card in the feed. A
    // failed read doesn't stop the mark: it is saved without a document.
    const [cvs, resumes] = await Promise.all([
      queryClient.fetchQuery({ queryKey: cvsKey, queryFn: fetchCvs, staleTime: 60_000 }).catch(() => []),
      queryClient
        .fetchQuery({ queryKey: resumesKey(job.id), queryFn: () => fetchResumes(job.id), staleTime: 10_000 })
        .then((r) => r.versions)
        .catch(() => []),
    ])
    setLoading(false)
    if (cvs.length || resumes.length) setAsking({ status, cvs, resumes })
    else save.mutate({ status })
  }
  const noted = job.application?.cvId != null || job.application?.resumeId != null
  const asks = (value: string, on: boolean) => !on && (value === 'applied' || (value === 'interview' && !noted))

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
        <SentQuestion
          cvs={asking.cvs}
          resumes={asking.resumes}
          current={job.application}
          saveLabel={asking.status === 'applied' ? 'Mark applied' : 'Mark interview'}
          onClose={() => setAsking(null)}
          onSave={(sent) => {
            save.mutate({ status: asking.status, ...sent })
            setAsking(null)
          }}
        />
      )}
    </div>
  )
}

// What an application was sent with, on the job page: a resume version
// tailored to the job, or a CV, and a way to set or change it
export function SentWith({ job }: { job: JobListItem }) {
  const save = useSaveApplication(job.id)
  const cvs = useQuery({ queryKey: cvsKey, queryFn: fetchCvs })
  const resumes = useQuery({ queryKey: resumesKey(job.id), queryFn: () => fetchResumes(job.id) })
  const [open, setOpen] = useState(false)
  const application = job.application
  // Only once applied (or at the interview), and only when there is
  // something to name
  const sent = application?.appliedAt || application?.status === 'applied' || application?.status === 'interview'
  const versions = resumes.data?.versions ?? []
  if (!application || !sent || (!cvs.data?.length && !versions.length)) return null
  const cv = cvs.data?.find((c) => c.id === application.cvId)
  const resume = versions.find((v) => v.id === application.resumeId)
  return (
    <p className="text-sm text-muted-foreground">
      {resume ? (
        <>
          Sent with the{' '}
          <a href="#resume-title" className="font-semibold text-foreground">
            tailored resume v{resume.version}
          </a>
          .{' '}
        </>
      ) : cv ? (
        <>
          Sent with <b className="font-semibold text-foreground">{cv.filename}</b>.{' '}
        </>
      ) : (
        'Nothing noted as sent with this application. '
      )}
      <button type="button" className={LINK_BTN} onClick={() => setOpen(true)} disabled={save.isPending}>
        {resume || cv ? 'Change' : 'Say what you sent'}
      </button>
      {open && (
        <SentQuestion
          cvs={cvs.data ?? []}
          resumes={versions}
          current={application}
          saveLabel="Save"
          onClose={() => setOpen(false)}
          onSave={(doc) => {
            save.mutate(doc)
            setOpen(false)
          }}
        />
      )}
    </p>
  )
}

type Option = { key: string; doc: SentDoc; name: string; hint: string }

// What did you send: the job's tailored resume versions first (newest
// first), then the CV files, then "I won't say"
function SentQuestion({
  cvs,
  resumes,
  current,
  saveLabel,
  onClose,
  onSave,
}: {
  cvs: Cv[]
  resumes: ResumeVersion[]
  current: Partial<SentDoc> | null
  saveLabel: string
  onClose: () => void
  onSave: (sent: SentDoc) => void
}) {
  const options: Option[] = [
    ...resumes.map((v) => ({
      key: `r${v.id}`,
      doc: { cvId: null, resumeId: v.id },
      name: `Tailored resume v${v.version}`,
      hint: `${v.source === 'ai' ? 'written by AI' : 'your edit'} · ${formatDate(v.createdAt)}${v.stale ? ' · outdated' : ''}`,
    })),
    ...cvs.map((cv) => ({
      key: `c${cv.id}`,
      doc: { cvId: cv.id, resumeId: null },
      name: cv.filename,
      hint: `CV uploaded ${formatDate(cv.uploadedAt)}`,
    })),
    { key: 'none', doc: { cvId: null, resumeId: null }, name: 'I won’t say', hint: 'nothing is noted' },
  ]
  // The one already noted, else the newest resume, else the newest CV
  const noted = current?.resumeId != null ? `r${current.resumeId}` : current?.cvId != null ? `c${current.cvId}` : null
  const [picked, setPicked] = useState(
    options.some((o) => o.key === noted) ? noted! : options[0].key,
  )
  return (
    <Modal
      title="What did you send?"
      onClose={onClose}
      actions={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(options.find((o) => o.key === picked)!.doc)}>{saveLabel}</Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">The resume or CV you sent</legend>
        {options.map((option) => (
          <label
            key={option.key}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm',
              picked === option.key && 'border-primary bg-accent',
            )}
          >
            <input
              type="radio"
              name="sent"
              className="mt-1 accent-primary"
              checked={picked === option.key}
              onChange={() => setPicked(option.key)}
            />
            <span className="flex min-w-0 flex-col">
              <b className="truncate font-semibold">{option.name}</b>
              <span className="text-xs text-faint">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-faint">
        So you know later which version this company has. It can be changed on the job page.
      </p>
    </Modal>
  )
}
