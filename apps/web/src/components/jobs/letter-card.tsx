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
  type Letter,
  type LetterPart,
} from '@/lib/letters'
import type { Fact } from '@/lib/profile'
import { AI_CARD, BTN, BTN_PLAIN, CARD, ICON_BTN, INPUT } from '@/lib/styles'
import { cn } from '@/lib/utils'

type FactsById = Map<number, Fact>

const PARTS = [
  {
    key: 'coverLetter',
    part: 'cover_letter',
    title: 'Cover letter',
    hint: 'No greeting or sign-off: paste it where the form asks for a cover letter.',
  },
  {
    key: 'experienceSummary',
    part: 'experience_summary',
    title: 'Experience summary',
    hint: 'For a form’s “Summarise your experience”.',
  },
] as const
type PartInfo = (typeof PARTS)[number]

// A cover letter and an experience summary for this job, either or both:
// the model writes the ones I tick in one call, from my profile facts only,
// each pointing at the facts behind it. Each text keeps its own versions;
// an edit I save is a new version of that text.
export function LetterCard({ job, facts }: { job: JobDetail; facts: Fact[] }) {
  const queryClient = useQueryClient()
  const list = useQuery({
    queryKey: lettersKey(job.id),
    queryFn: () => fetchLetters(job.id),
    refetchInterval: (q) => (q.state.data?.running ? 3000 : false),
  })
  const versions = list.data?.versions ?? []
  const [asked, setAsked] = useState<LetterPart[]>(['cover_letter', 'experience_summary'])
  // Bumped by each new version: every text shows its newest again
  const [generation, setGeneration] = useState(0)
  const byId: FactsById = new Map(facts.flatMap((f) => (f.id === undefined ? [] : [[f.id, f] as const])))

  const showNew = (l: Letter) => {
    setGeneration((g) => g + 1)
    queryClient.setQueryData(lettersKey(job.id), (old: { running: boolean; versions: Letter[] } | undefined) =>
      old ? { ...old, versions: [l, ...old.versions.filter((v) => v.id !== l.id)] } : old,
    )
    return queryClient.invalidateQueries({ queryKey: lettersKey(job.id) })
  }
  const canWrite = facts.length > 0
  const written = PARTS.filter((p) => versions.some((v) => v.content[p.key]))

  const writer = (
    <div className="flex flex-col gap-2">
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
        <legend className="sr-only">Texts to write</legend>
        {PARTS.map((p) => (
          <label key={p.part} className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              className="size-4 accent-[var(--ai)]"
              checked={asked.includes(p.part)}
              onChange={(e) =>
                setAsked((a) =>
                  PARTS.map((q) => q.part).filter((q) => (q === p.part ? e.target.checked : a.includes(q))),
                )
              }
            />
            {p.title}
          </label>
        ))}
      </fieldset>
      {asked.length ? (
        <AiCallButton
          // Keyed by the texts: their price differs
          id={['letter', job.id, ...asked]}
          label={written.length ? 'Write a new version' : 'Write'}
          run="Write"
          runningLabel="Writing…"
          quiet={written.length > 0}
          estimate={() => estimateLetter(job.id, asked)}
          call={() => writeLetter(job.id, asked)}
          onSuccess={showNew}
          errorText={letterError}
        />
      ) : (
        <p className="text-[13px] text-muted-foreground">Tick the texts to write.</p>
      )}
    </div>
  )

  return (
    <section className={cn(CARD, AI_CARD)} aria-labelledby="letter-title">
      <div className="flex items-center gap-2">
        <h2 id="letter-title" className="scroll-mt-20 text-[17px]">
          Cover letter & summary
        </h2>
        <InfoTip label="About the cover letter and summary">
          Written by the AI from your profile facts and this posting. The cover letter says why this role, how you’d be
          useful in it and who you are; the experience summary is a few sentences about your experience for application
          forms. Tick the ones you need. Code checks that no fact or number is invented. Each edit you save is a new
          version.
        </InfoTip>
      </div>

      {list.isPending ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : list.isError ? (
        <p role="alert" className="text-bad">
          Could not load the cover letters for this job.
        </p>
      ) : !canWrite && !written.length ? (
        <p className="text-[13px] text-muted-foreground">Add facts to your profile first: both texts are written from them.</p>
      ) : (
        <>
          {!written.length && !list.data.running && (
            <EmptyState ai icon={Mail} title="No cover letter or summary for this job yet">
              A cover letter about why this role and how you’d be useful in it, and a short summary of your experience.
              Both from your profile facts only.
            </EmptyState>
          )}
          {written.map((p) => (
            <PartVersions
              key={`${p.key}-${generation}`}
              info={p}
              jobId={job.id}
              versions={versions.filter((v) => v.content[p.key])}
              byId={byId}
              onSaved={showNew}
            />
          ))}
          {list.data.running ? <Writing /> : canWrite && writer}
        </>
      )}
    </section>
  )
}

// One text with its own versions: the newest shown, a picker for the
// others, and its editor
function PartVersions({
  info,
  jobId,
  versions,
  byId,
  onSaved,
}: {
  info: PartInfo
  jobId: number
  versions: Letter[]
  byId: FactsById
  onSaved: (l: Letter) => unknown
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const current = versions.find((v) => v.id === picked) ?? versions[0]
  const text = current.content[info.key]!
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold">{info.title}</h3>
        {!editing && (
          <div className="flex items-center gap-1">
            <VersionPicker
              versions={versions}
              value={current.id}
              sentId={null}
              onChange={setPicked}
              label={`${info.title} version`}
            />
            {text.factIds.length > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="px-1 text-[12.5px] text-faint hover:text-foreground">
                    {text.factIds.length} {text.factIds.length === 1 ? 'fact' : 'facts'}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" align="end" className="max-w-[360px]">
                  <Sources ids={text.factIds} byId={byId} />
                </TooltipContent>
              </Tooltip>
            )}
            <IconTip label={`Edit this ${info.title.toLowerCase()}`}>
              <button
                type="button"
                className={ICON_BTN}
                onClick={() => setEditing(true)}
                aria-label={`Edit the ${info.title.toLowerCase()}`}
              >
                <Pencil className="size-4" aria-hidden />
              </button>
            </IconTip>
            <CopyButton text={text.text} what={info.title} />
          </div>
        )}
      </div>
      {current.stale && !editing && (
        <p className="text-[12.5px] text-warn">Your profile changed after this version: it may miss facts you added.</p>
      )}
      {editing ? (
        <Editor
          key={current.id}
          jobId={jobId}
          letter={current}
          info={info}
          byId={byId}
          onDone={(saved) => {
            setEditing(false)
            if (saved) void onSaved(saved)
          }}
        />
      ) : (
        <div className="flex flex-col gap-2 text-[14px] leading-relaxed">
          {text.text.split(/\n\s*\n/).map((para, i) => (
            <p key={i} className="whitespace-pre-line">
              {para}
            </p>
          ))}
        </div>
      )}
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
      <Loader2 className="size-4 animate-spin" aria-hidden /> Writing from your profile and the posting… usually 5–20
      seconds. You can leave this page; it is saved.
    </p>
  )
}

function Editor({
  jobId,
  letter,
  info,
  byId,
  onDone,
}: {
  jobId: number
  letter: Letter
  info: PartInfo
  byId: FactsById
  onDone: (saved: Letter | null) => void
}) {
  const original = letter.content[info.key]!
  const [text, setText] = useState(original.text)
  const save = useMutation({
    // The new version holds this text only: the other keeps its own versions
    mutationFn: () => saveLetterEdit(jobId, letter.id, { [info.key]: { ...original, text } }),
    onSuccess: (saved) => onDone(saved),
  })
  const empty = !text.trim()
  return (
    <div className="flex flex-col gap-2 text-[14px]">
      <textarea
        aria-label={info.title}
        className={cn(INPUT, 'resize-y', info.key === 'coverLetter' ? 'min-h-[260px]' : 'min-h-[110px]')}
        maxLength={3000}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <span className="text-[12px] text-faint">{info.hint}</span>
      <SourceNote ids={original.factIds} byId={byId} />
      {(empty || save.isError) && (
        <p role="alert" className="text-sm text-bad">
          {empty
            ? `The ${info.title.toLowerCase()} is empty.`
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
          disabled={empty || text === original.text || save.isPending}
          onClick={() => save.mutate()}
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
