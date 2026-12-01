import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, FileText, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { IconTip } from '@/components/icon-tip'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { AnalyseCvDialog } from '@/components/profile/analyse-cv-dialog'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { cvFileUrl, cvsKey, deleteCv, fetchCvs, fileSize, MAX_CV_BYTES, uploadCv, type Cv } from '@/lib/cvs'
import { formatDate } from '@/lib/format'
import { jobsKey } from '@/lib/jobs'
import { AI_BTN, BTN_SM, CARD, ICON_BTN } from '@/lib/styles'
import { cn } from '@/lib/utils'

// What went wrong with an upload, in words for the person who chose the file
function uploadError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 413) return 'The file is larger than 5 MB. Export a smaller PDF and try again.'
    return err.message
  }
  return 'Could not reach the API. The file was not uploaded.'
}

// The prototype's "Your CVs" card: the files I uploaded, kept as they are,
// which an Applied mark can name. "Read with AI" turns one into
// suggestions for the profile (M7), the cost shown first.
export function CvsCard() {
  const queryClient = useQueryClient()
  const cvs = useQuery({ queryKey: cvsKey, queryFn: fetchCvs })
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  // A file refused here, before it is sent: too big or not a PDF
  const [refused, setRefused] = useState('')
  const [removing, setRemoving] = useState<Cv | null>(null)
  const [analysing, setAnalysing] = useState<Cv | null>(null)

  const upload = useMutation({
    mutationFn: uploadCv,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cvsKey }),
  })
  const remove = useMutation({
    mutationFn: (cv: Cv) => deleteCv(cv.id),
    onSuccess: () => {
      setRemoving(null)
      void queryClient.invalidateQueries({ queryKey: cvsKey })
      // A job page showing "sent with" this CV shows no CV now
      void queryClient.invalidateQueries({ queryKey: jobsKey })
    },
  })

  const send = (file: File | undefined) => {
    if (!file) return
    setRefused('')
    upload.reset()
    // The API checks both again; these just answer at once
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      return setRefused(`${file.name} is not a PDF. Export your CV to PDF and try again.`)
    }
    if (file.size > MAX_CV_BYTES) return setRefused(`${file.name} is larger than 5 MB.`)
    upload.mutate(file)
  }

  const picker = (
    <input
      ref={input}
      type="file"
      accept="application/pdf,.pdf"
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        send(e.target.files?.[0])
        // The same file can be chosen again after an error
        e.target.value = ''
      }}
    />
  )
  const choose = () => input.current?.click()
  const error = refused || (upload.isError ? uploadError(upload.error) : '')

  if (cvs.isPending) return <Skeleton className="h-32 rounded-lg" aria-label="Loading your CVs" />
  if (cvs.isError) {
    return (
      <section className={CARD}>
        <h2 className="text-[17px]">Your CVs</h2>
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-bad-bg px-4 py-[11px] text-sm">
          <span>
            <b className="text-bad">Could not load your CVs.</b> The API did not answer.
          </span>
          <Button size="sm" variant="outline" onClick={() => cvs.refetch()}>
            Try again
          </Button>
        </div>
      </section>
    )
  }

  const list = cvs.data
  return (
    <section className={CARD}>
      {picker}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[17px]">{list.length ? 'Your CVs' : 'Start with your CV'}</h2>
          <p className="text-[13px] text-muted-foreground">The quickest way to fill the profile: AI reads a CV and suggests facts, skills and roles.</p>
        </div>
        {list.length > 0 && (
          // The page's main action when a CV is there: a newer CV is how the profile grows
          <Button className="shrink-0" onClick={choose} disabled={upload.isPending}>
            <Plus aria-hidden /> Add a CV
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-bad-bg px-4 py-[11px] text-sm">
          <b className="text-bad">Not uploaded.</b> {error}
        </div>
      )}

      {list.length === 0 || upload.isPending ? (
        // The prototype's .drop
        <div
          className={cn(
            'flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-[18px] py-[22px] text-center text-muted-foreground',
            dragging && 'border-primary bg-accent',
          )}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            send(e.dataTransfer.files[0])
          }}
        >
          {upload.isPending ? (
            <span role="status" className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Uploading {upload.variables?.name}…
            </span>
          ) : (
            <>
              <b className="text-foreground">Drop your CV here</b>
              <span>or</span>
              <Button onClick={choose}>Choose file</Button>
              <span className="text-[12.5px] text-faint">PDF, up to 5 MB. More versions can be added later.</span>
            </>
          )}
        </div>
      ) : null}

      {list.length > 0 && (
        <div className="flex flex-col gap-2">
          {list.map((cv) => (
            // The prototype's .cvrow
            <div key={cv.id} className="flex flex-wrap items-center gap-3 rounded-[10px] border px-3.5 py-3">
              {/* The file as a tile, like a company's logo on a job card */}
              <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[9px] bg-accent text-primary">
                <FileText className="size-5" />
              </div>
              <div className="flex min-w-0 flex-[1_1_200px] flex-col">
                <b className="truncate text-[15px] font-semibold">{cv.filename}</b>
                <span className="text-[12.5px] text-faint">
                  uploaded {formatDate(cv.uploadedAt)} · {fileSize(cv.size)}
                  {cv.sentWith > 0 && ` · sent with ${cv.sentWith} ${cv.sentWith === 1 ? 'application' : 'applications'}`}
                </span>
              </div>
              {/* The main action, in the AI's colour; opening and removing stay quiet */}
              <button
                type="button"
                className={cn(BTN_SM, AI_BTN)}
                onClick={() => setAnalysing(cv)}
                aria-label={`Read ${cv.filename} with AI`}
              >
                <Sparkles className="size-3.5" aria-hidden /> Read with AI
              </button>
              <div className="flex gap-1">
                <IconTip label="Open the file"><a className={cn(ICON_BTN, 'no-underline')} href={cvFileUrl(cv.id)} target="_blank" rel="noreferrer" aria-label={`Open ${cv.filename}`}>
                  <ExternalLink className="size-4" aria-hidden />
                </a></IconTip>
                <IconTip label="Remove this CV"><button type="button" className={cn(ICON_BTN, 'hover:text-bad')} onClick={() => setRemoving(cv)} aria-label={`Remove ${cv.filename}`}>
                  <Trash2 className="size-4" aria-hidden />
                </button></IconTip>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-[12.5px] text-faint">
        {list.length
          ? 'You check each suggestion before it enters your profile. When you mark a job Applied, you pick the CV you sent.'
          : 'Your CV is kept as a file. When you mark a job Applied, you can say which CV you sent.'}
      </p>

      {analysing && <AnalyseCvDialog cv={analysing} onClose={() => setAnalysing(null)} />}

      {removing && (
        <Modal
          title="Remove this CV?"
          onClose={() => {
            setRemoving(null)
            remove.reset()
          }}
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setRemoving(null)
                  remove.reset()
                }}
              >
                Cancel
              </Button>
              <Button disabled={remove.isPending} onClick={() => remove.mutate(removing)}>
                <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Remove CV</>]}>
                  {remove.isPending && <Loader2 className="animate-spin" aria-hidden />}
                  Remove CV
                </StableLabel>
              </Button>
            </>
          }
        >
          <p className="text-sm">
            <b className="font-semibold">{removing.filename}</b> is deleted with its file.{' '}
            {removing.sentWith > 0
              ? removing.sentWith === 1
                ? 'The application sent with it keeps its status, without the CV.'
                : `The ${removing.sentWith} applications sent with it keep their status, without the CV.`
              : 'No application was marked as sent with it.'}
          </p>
          {remove.isError && (
            <p role="alert" className="text-[13px] text-bad">
              Not removed: {remove.error instanceof ApiError ? remove.error.message : 'the API did not answer'}.
            </p>
          )}
        </Modal>
      )}
    </section>
  )
}
