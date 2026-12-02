import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Mail, Pencil } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { AiCallButton } from '@/components/jobs/ai-call-button'
import { SourceNote, Sources, VersionPicker } from '@/components/jobs/resume-card'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { aiCallError } from '@/lib/ai-errors'
import { ApiError } from '@/lib/api'
import type { JobDetail } from '@/lib/jobs'
import {
  estimateLetter,
  fetchLetters,
  lettersKey,
  saveLetterEdit,
  writeLetter,
  type GroundedText,
  type Letter,
  type LetterContent,
} from '@/lib/letters'
import type { Fact } from '@/lib/profile'
import { AI_CARD, BTN, BTN_PLAIN, CARD, ICON_BTN, INPUT } from '@/lib/styles'
import { cn } from '@/lib/utils'

type FactsById = Map<number, Fact>

const PARTS = [
  {
    key: 'coverLetter',
    title: 'Cover letter',
    hint: 'No greeting or sign-off: paste it where the form asks for a cover letter.',
  },
  {
    key: 'experienceSummary',
    title: 'Experience summary',
    hint: 'For a form’s “Summarise your experience”.',
  },
] as const

// A short cover letter and an experience summary for this job: the model
// writes both in one call from my profile facts only, each pointing at the
// facts behind it. I can edit them; each save is a new version.
export function LetterCard({ job, facts }: { job: JobDetail; facts: Fact[] }) {
  const queryClient = useQueryClient()
  const list = useQuery({
    queryKey: lettersKey(job.id),
    queryFn: () => fetchLetters(job.id),
    refetchInterval: (q) => (q.state.data?.running ? 3000 : false),
  })
  const versions = list.data?.versions ?? []
  const [picked, setPicked] = useState<number | null>(null)
  const shown = versions.find((v) => v.id === picked) ?? versions[0] ?? null
  const [editing, setEditing] = useState(false)
  const byId: FactsById = new Map(facts.flatMap((f) => (f.id === undefined ? [] : [[f.id, f] as const])))

  const showNew = (l: Letter) => {
    setPicked(l.id)
    return queryClient.invalidateQueries({ queryKey: lettersKey(job.id) })
  }

  const write = (label: string, quiet?: boolean) => (
    <AiCallButton
      id={['letter', job.id]}
      label={label}
      run="Write"
      runningLabel="Writing…"
      quiet={quiet}
      estimate={() => estimateLetter(job.id)}
      call={() => writeLetter(job.id)}
      onSuccess={showNew}
      errorText={letterError}
    />
  )
  const canWrite = facts.length > 0

  return (
    <section className={cn(CARD, AI_CARD)} aria-labelledby="letter-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="letter-title" className="scroll-mt-20 text-[17px]">
            Cover letter
          </h2>
          <InfoTip label="About the cover letter">
            A short cover letter and an experience summary for this job, written in one model call from your profile
            facts only. Code checks that no fact or number is invented. Each edit you save is a new version.
          </InfoTip>
        </div>
        {shown && !editing && (
          <div className="flex items-center gap-2">
            <VersionPicker
              versions={versions}
              value={shown.id}
              sentId={null}
              onChange={setPicked}
              label="Cover letter version"
            />
            <IconTip label="Edit this version">
              <button type="button" className={ICON_BTN} onClick={() => setEditing(true)} aria-label="Edit the cover letter">
                <Pencil className="size-4" aria-hidden />
              </button>
            </IconTip>
          </div>
        )}
      </div>

      {list.isPending ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : list.isError ? (
        <p role="alert" className="text-bad">
          Could not load the cover letters for this job.
        </p>
      ) : !shown ? (
        list.data.running ? (
          <Writing />
        ) : !canWrite ? (
          <p className="text-[13px] text-muted-foreground">Add facts to your profile first: both texts are written from them.</p>
        ) : (
          <EmptyState ai icon={Mail} title="No cover letter for this job yet" action={write('Write a cover letter')}>
            A short cover letter and an experience summary, both about what this posting asks, from your profile facts
            only.
          </EmptyState>
        )
      ) : (
        <>
          {shown.stale && !editing && (
            <div className="flex flex-col gap-1 rounded-[10px] bg-warn-bg px-4 py-3">
              <b className="font-semibold text-warn">Your profile changed after this version</b>
              <span className="text-[13px] text-muted-foreground">
                It may miss facts you added. A new version is one more model call.
              </span>
            </div>
          )}
          {editing ? (
            <Editor
              key={shown.id}
              jobId={job.id}
              letter={shown}
              byId={byId}
              onDone={(saved) => {
                setEditing(false)
                if (saved) void showNew(saved)
              }}
            />
          ) : (
            PARTS.map((p) => <Part key={p.key} title={p.title} text={shown.content[p.key]} byId={byId} />)
          )}
          {!editing && (list.data.running ? <Writing /> : canWrite && write('Write a new version', true))}
        </>
      )}
    </section>
  )
}

// One text, as it will be pasted: its paragraphs, a Copy button, and its
// sources on hover
function Part({ title, text, byId }: { title: string; text: GroundedText; byId: FactsById }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card px-5 py-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        <div className="flex items-center gap-1">
          {text.factIds.length > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="text-[12.5px] text-faint hover:text-foreground">
                  {text.factIds.length} {text.factIds.length === 1 ? 'fact' : 'facts'}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" align="end" className="max-w-[360px]">
                <Sources ids={text.factIds} byId={byId} />
              </TooltipContent>
            </Tooltip>
          )}
          <CopyButton text={text.text} what={title} />
        </div>
      </div>
      <div className="flex flex-col gap-2 text-[14px] leading-relaxed">
        {text.text.split(/\n\s*\n/).map((para, i) => (
          <p key={i} className="whitespace-pre-line">
            {para}
          </p>
        ))}
      </div>
    </div>
  )
}

function CopyButton({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const flash = (s: 'copied' | 'failed') => {
    setState(s)
    setTimeout(() => setState('idle'), 1500)
  }
  const tip =
    state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy: select the text instead' : `Copy the ${what.toLowerCase()}`
  return (
    <IconTip label={tip}>
      <button
        type="button"
        className={ICON_BTN}
        aria-label={`Copy the ${what.toLowerCase()}`}
        onClick={() => {
          // No clipboard over plain http on another host: say so
          const write = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))
          write.then(
            () => flash('copied'),
            () => flash('failed'),
          )
        }}
      >
        {state === 'copied' ? <Check className="size-4 text-ok" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </button>
    </IconTip>
  )
}

function Writing() {
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Writing a cover letter from your profile… usually 5–20
      seconds. You can leave this page; it is saved.
    </p>
  )
}

function Editor({
  jobId,
  letter,
  byId,
  onDone,
}: {
  jobId: number
  letter: Letter
  byId: FactsById
  onDone: (saved: Letter | null) => void
}) {
  const [draft, setDraft] = useState<LetterContent>(() => structuredClone(letter.content))
  const save = useMutation({
    mutationFn: (content: LetterContent) => saveLetterEdit(jobId, letter.id, content),
    onSuccess: (saved) => onDone(saved),
  })
  const problem = PARTS.find((p) => !draft[p.key].text.trim())
  const unchanged = JSON.stringify(draft) === JSON.stringify(letter.content)
  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card px-5 py-4 text-[14px]">
      {PARTS.map((p) => (
        <label key={p.key} className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
          {p.title}
          <textarea
            aria-label={p.title}
            className={cn(INPUT, 'resize-y', p.key === 'coverLetter' ? 'min-h-[220px]' : 'min-h-[110px]')}
            maxLength={3000}
            value={draft[p.key].text}
            onChange={(e) => {
              const text = e.target.value
              setDraft((d) => ({ ...d, [p.key]: { ...d[p.key], text } }))
            }}
          />
          <span className="text-[12px] text-faint">{p.hint}</span>
          <SourceNote ids={draft[p.key].factIds} byId={byId} />
        </label>
      ))}
      {(problem || save.isError) && (
        <p role="alert" className="text-sm text-bad">
          {problem
            ? `The ${problem.title.toLowerCase()} is empty.`
            : save.error instanceof ApiError
              ? save.error.message
              : 'Could not reach the API.'}{' '}
          Nothing was saved.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(BTN, 'border-primary bg-primary text-primary-foreground')}
          disabled={Boolean(problem) || unchanged || save.isPending}
          onClick={() => save.mutate(draft)}
        >
          {save.isPending ? 'Saving…' : 'Save as a new version'}
        </button>
        <button type="button" className={cn(BTN, BTN_PLAIN)} disabled={save.isPending} onClick={() => onDone(null)}>
          Cancel
        </button>
        <span className="text-[12.5px] text-faint">v{letter.version} stays as it is.</span>
      </div>
    </div>
  )
}

function letterError(err: unknown): string {
  if (err instanceof ApiError && err.code === 'letter_running') {
    return 'A cover letter for this job is being written already: it appears here when it’s done.'
  }
  return aiCallError(err, 'Writing the cover letter')
}
