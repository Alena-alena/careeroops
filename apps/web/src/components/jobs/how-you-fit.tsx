import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileSearch, Loader2, Sparkles, UserRound } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Link } from 'react-router'
import { InfoTip } from '@/components/info-tip'
import { AiCallButton } from '@/components/jobs/ai-call-button'
import { aiCallError } from '@/lib/ai-errors'
import { AiMark, VerdictPill } from '@/components/jobs/verdict'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import {
  assessFit,
  deleteFeedback,
  estimateFit,
  readJob,
  jobsKey,
  saveFeedback,
  VERDICT_HELP,
  type AssessmentState,
  type FeedbackInput,
  type FitVerdict,
  type JobDetail,
  type Requirement,
  type StoredAssessment,
} from '@/lib/jobs'
import type { Fact } from '@/lib/profile'
import { AI_CARD, BTN, BTN_ON, BTN_SM, CARD, INPUT, LINK_BTN, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The prototype's "How you fit" block (M7): the AI's verdict on the job
// against my confirmed profile, in each state the API reports. Every match
// points at the facts behind it. A new assessment costs a call, so the
// button shows its price and the month's budget first; nothing runs on its
// own here.
export function HowYouFit({ job, facts }: { job: JobDetail; facts: Fact[] }) {
  const state = job.assessment
  if (!state) return null
  return (
    <section className={cn(CARD, AI_CARD)} aria-labelledby="fit-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* scroll-mt: below the sticky title bar when a link scrolls here */}
        <h2 id="fit-title" className="scroll-mt-20 text-[17px]">
          How you fit
        </h2>
        {'assessment' in state && state.assessment && (
          <span className="flex items-center gap-2.5">
            <AiMark>AI assessment</AiMark>
            <InfoTip label="About this assessment">
              {state.assessment.promptVersion} · {state.assessment.model} · against profile v
              {state.assessment.profileVersion} · {formatDate(state.assessment.createdAt)}
              {state.status === 'stale' && ' · outdated'}
            </InfoTip>
            <VerdictPill verdict={state.assessment.verdict} stale={state.status === 'stale'} />
          </span>
        )}
      </div>
      <Body job={job} state={state} facts={facts} />
    </section>
  )
}

function Body({ job, state, facts }: { job: JobDetail; state: AssessmentState; facts: Fact[] }) {
  switch (state.status) {
    case 'unavailable':
      return state.reason === 'no_facts' ? (
        <EmptyState
          ai
          icon={UserRound}
          title="No facts to judge from yet"
          action={
            <Link to="/profile" className="text-primary">
              Add facts or read a CV
            </Link>
          }
        >
          An assessment cites your profile facts as evidence, and your profile has none yet.
        </EmptyState>
      ) : (
        <EmptyState ai icon={FileSearch} title="Not read by the AI yet" action={<ReadButton job={job} />}>
          The AI judges the fit from its reading of the posting, and this one isn’t read: the radar reads the jobs it
          found in the last 30 days. Read it now, then assess it.
        </EmptyState>
      )
    case 'none':
      return (
        <EmptyState ai icon={Sparkles} title="Not assessed yet" action={<AssessButton job={job} label="Assess fit" />}>
          New jobs that pass your rules are assessed after they are read; this one can be assessed now.
        </EmptyState>
      )
    case 'running':
      return (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Assessing against your profile… usually 5–15
          seconds. You can leave this page; the result is saved.
        </p>
      )
    case 'error':
      return (
        <>
          <div role="alert" className="flex flex-col gap-1 rounded-[10px] bg-bad-bg px-4 py-3 text-foreground">
            <b className="font-semibold text-bad">The last assessment failed</b>
            <span>{failedReason(state.error)} Nothing was saved from it.</span>
          </div>
          {state.assessment && <Assessment job={job} a={state.assessment} facts={facts} />}
          <AssessButton job={job} label="Try again" />
        </>
      )
    case 'stale':
      return (
        <>
          {/* A warning, so amber like every other; only its button, which
              calls the model, is in the AI's violet */}
          <div className="flex flex-col gap-1 rounded-[10px] bg-warn-bg px-4 py-3 text-foreground">
            <b className="font-semibold text-warn">
              {state.because.includes('profile') && state.because.includes('job')
                ? 'Your profile and the posting changed after this assessment'
                : state.because.includes('profile')
                  ? 'Your profile changed after this assessment'
                  : 'The posting changed after this assessment'}
            </b>
            <span className="text-[13px] text-muted-foreground">The verdict may be different now. A new assessment is one more model call.</span>
            <AssessButton job={job} label="Assess again" />
          </div>
          <Assessment job={job} a={state.assessment} facts={facts} />
        </>
      )
    case 'ready':
      return (
        <>
          <Assessment job={job} a={state.assessment} facts={facts} />
          <AssessButton job={job} label="Re-run assessment" quiet />
        </>
      )
  }
}

// The verdict's meaning, the summary, the requirements met (each with its
// facts) and the gaps
function Assessment({ job, a, facts }: { job: JobDetail; a: StoredAssessment; facts: Fact[] }) {
  const byId = new Map(facts.flatMap((f) => (f.id === undefined ? [] : [[f.id, f] as const])))
  const met = a.requirements.filter((r) => r.status === 'met')
  const partial = a.requirements.filter((r) => r.status === 'partial')
  const missing = a.requirements.filter((r) => r.status === 'missing')
  const must = a.requirements.filter((r) => r.importance === 'must')
  return (
    <div className="flex flex-col gap-3">
      <p className="-mt-1 text-[13px] text-muted-foreground">{VERDICT_HELP[a.verdict]}</p>
      <p className="text-[14px] leading-relaxed text-foreground">{a.summary}</p>
      {must.length > 0 && (
        <p className="text-[13px] text-muted-foreground">
          <b className="text-foreground tabular-nums">
            {must.filter((r) => r.status === 'met').length} of {must.length}
          </b>{' '}
          must-haves met
          {partial.some((r) => r.importance === 'must') &&
            `, ${partial.filter((r) => r.importance === 'must').length} partly`}
          {a.coverage !== null && ` · coverage ${Math.round(a.coverage * 100)}%`}
        </p>
      )}
      {met.length > 0 && (
        <Group title="Matches" hint="each one points to facts in your profile">
          {met.map((r) => (
            <Row key={r.requirement} r={r} byId={byId} />
          ))}
        </Group>
      )}
      {partial.length > 0 && (
        <Group title="Partly there">
          {partial.map((r) => (
            <Row key={r.requirement} r={r} byId={byId} />
          ))}
        </Group>
      )}
      {missing.length > 0 && (
        <Group title="Gaps">
          {missing.map((r) => (
            <Row key={r.requirement} r={r} byId={byId} />
          ))}
        </Group>
      )}
      {/* Keyed: a re-run is a new assessment, its feedback starts blank */}
      <FeedbackBlock key={a.id} jobId={job.id} a={a} />
    </div>
  )
}

const VERDICT_LABEL: Record<FitVerdict, string> = { ready: 'Ready', stretch: 'Stretch', not_yet: 'Not yet' }

// The prototype's "Do you agree with this assessment?": Agree saves at once;
// Disagree asks for my own verdict (Ready or Not yet, never the AI's own)
// and an optional reason. It feeds the agreement rate on the AI quality
// page; the feed keeps the AI's verdict and shows mine next to it.
function FeedbackBlock({ jobId, a }: { jobId: number; a: StoredAssessment }) {
  const queryClient = useQueryClient()
  const saved = a.feedback ?? null
  const [disagreeing, setDisagreeing] = useState(saved ? !saved.agree : false)
  const [myVerdict, setMyVerdict] = useState<'ready' | 'not_yet' | null>(
    saved && !saved.agree ? (saved.myVerdict as 'ready' | 'not_yet') : null,
  )
  const [comment, setComment] = useState(saved?.comment ?? '')
  const refresh = () => queryClient.invalidateQueries({ queryKey: jobsKey })
  const save = useMutation({
    mutationFn: (body: FeedbackInput) => saveFeedback(a.id, body),
    onSuccess: refresh,
  })
  const clear = useMutation({
    mutationFn: () => deleteFeedback(a.id),
    onSuccess: () => {
      setDisagreeing(false)
      setMyVerdict(null)
      setComment('')
      return refresh()
    },
  })
  // A verdict of my own differs from the AI's: from Stretch, either
  const choices = (['ready', 'not_yet'] as const).filter((v) => v !== a.verdict)
  const busy = save.isPending || clear.isPending
  const commentChanged = (comment.trim() || null) !== (saved?.comment ?? null)

  return (
    <div className="flex flex-col gap-2.5 border-t pt-3" aria-labelledby={`fb-${jobId}`}>
      <b id={`fb-${jobId}`} className="text-[14px] font-semibold">
        Do you agree with this assessment?
      </b>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Your view">
        <button
          type="button"
          aria-pressed={saved?.agree === true && !disagreeing}
          disabled={busy}
          className={cn(BTN, BTN_SM, saved?.agree === true && !disagreeing && BTN_ON)}
          onClick={() => {
            setDisagreeing(false)
            setMyVerdict(null)
            save.mutate({ agree: true, comment: null })
          }}
        >
          Agree
        </button>
        <button
          type="button"
          aria-pressed={disagreeing}
          disabled={busy}
          className={cn(BTN, BTN_SM, disagreeing && BTN_ON)}
          onClick={() => {
            setDisagreeing(true)
            if (choices.length === 1) setMyVerdict(choices[0])
          }}
        >
          Disagree
        </button>
      </div>
      {disagreeing && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
            What should the verdict be?
            <div className="flex gap-2" role="radiogroup" aria-label="My verdict">
              {choices.map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={myVerdict === v}
                  disabled={busy}
                  className={cn(BTN, BTN_SM, myVerdict === v && BTN_ON)}
                  onClick={() => setMyVerdict(v)}
                >
                  {VERDICT_LABEL[v]}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
            Why? Optional, but it helps when improving the prompt
            <textarea
              className={cn(INPUT, 'min-h-[70px] resize-y')}
              maxLength={1000}
              value={comment}
              placeholder="For example: it undervalues the customer-facing rollout"
              onChange={(e) => setComment(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={cn(BTN, BTN_SM, 'border-primary bg-primary text-primary-foreground')}
              disabled={!myVerdict || busy || (saved?.agree === false && saved.myVerdict === myVerdict && !commentChanged)}
              onClick={() =>
                myVerdict && save.mutate({ agree: false, myVerdict, comment: comment.trim() || null })
              }
            >
              {save.isPending ? 'Saving…' : 'Save my verdict'}
            </button>
          </div>
        </div>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-bad">
          {save.error instanceof ApiError ? save.error.message : 'Could not reach the API.'} Nothing was saved.
        </p>
      )}
      {saved && (
        <p className="text-[12.5px] text-faint">
          {saved.agree
            ? 'Saved: you agree. It counts toward the agreement rate on the AI quality page.'
            : `Saved: your verdict is ${VERDICT_LABEL[saved.myVerdict!]}. It counts as a disagreement on the AI quality page, and the feed shows it next to the AI’s.`}{' '}
          <button type="button" className={LINK_BTN} disabled={busy} onClick={() => clear.mutate()}>
            Take it back
          </button>
        </p>
      )}
    </div>
  )
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {/* Sub-heads in the text font: the heading font is for section titles */}
      <h3 className="font-sans text-[14px] font-semibold tracking-normal">
        {title}
        {hint && <span className="ml-2 text-[13px] font-normal text-muted-foreground">{hint}</span>}
      </h3>
      <ul className="flex flex-col gap-2">{children}</ul>
    </div>
  )
}

function Row({ r, byId }: { r: Requirement; byId: Map<number, Fact> }) {
  return (
    <li className="flex flex-col gap-0.5 text-[14px]">
      <span>
        <b className="font-semibold text-foreground">{r.requirement}</b>
        {r.importance === 'nice' && <span className={cn(PILL, 'ml-2 bg-muted text-muted-foreground')}>nice to have</span>}
        <span className="text-muted-foreground"> · {r.note}</span>
      </span>
      {r.fact_ids.length > 0 && (
        <ul className="flex flex-col gap-0.5 border-l-2 border-ai-line pl-3 text-[13px] text-muted-foreground">
          {r.fact_ids.map((id) => {
            const fact = byId.get(id)
            return (
              <li key={id}>
                {/* A fact deleted after the assessment: the id stays, the
                    text is gone */}
                {fact ? fact.text : <span className="text-faint">a fact since removed from your profile</span>}
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

// The button and its confirmation: the cost and the month's budget first,
// the call on the second click
// Reads the posting with the AI now (one model call, about $0.0003); then
// it can be assessed and a resume written for it
function ReadButton({ job }: { job: JobDetail }) {
  const queryClient = useQueryClient()
  const read = useMutation({
    mutationFn: () => readJob(job.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobsKey }),
  })
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button type="button" className={cn(BTN, BTN_ON)} disabled={read.isPending} onClick={() => read.mutate()}>
        {read.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {read.isPending ? 'Reading…' : 'Read with AI'}
      </button>
      {read.isError ? (
        <p role="alert" className="text-sm text-bad">
          {aiCallError(read.error, 'Reading the posting')}
        </p>
      ) : (
        <span className="text-[12.5px] text-faint">One model call, about $0.0003</span>
      )}
    </div>
  )
}

function AssessButton({ job, label, quiet }: { job: JobDetail; label: string; quiet?: boolean }) {
  const queryClient = useQueryClient()
  return (
    <AiCallButton
      id={['assess', job.id]}
      label={label}
      run="Assess"
      runningLabel="Assessing…"
      quiet={quiet}
      estimate={() => estimateFit(job.id)}
      call={() => assessFit(job.id)}
      // The page, the card in the feed and the facets all change
      onSettled={() => queryClient.invalidateQueries({ queryKey: jobsKey })}
      errorText={assessError}
    />
  )
}

// What a failed call stored on the job means, in words
function failedReason(code: string): string {
  switch (code) {
    case 'ai_bad_response':
      return 'The model’s answer was refused: it cited something your profile doesn’t have, or broke the format.'
    case 'llm_invalid_response':
      return 'The model answered in the wrong shape twice.'
    case 'ai_timeout':
      return 'The AI service took too long.'
    case 'llm_provider_error':
    case 'ai_unavailable':
      return 'The model provider failed.'
    default:
      return `The call failed (${code}).`
  }
}

function assessError(err: unknown): string {
  if (err instanceof ApiError && err.code === 'assessment_running') {
    return 'This job is being assessed already: the result appears here when it’s done.'
  }
  return aiCallError(err, 'The assessment')
}
