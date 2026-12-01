import { useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/info-tip'
import { AiMark, VerdictPill } from '@/components/jobs/verdict'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import {
  assessFit,
  deleteFeedback,
  estimateFit,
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
import { usd } from '@/lib/suggestions'
import { AI_BTN, AI_CARD, BTN, BTN_ON, BTN_SM, CARD, INPUT, LINK_BTN, PILL } from '@/lib/styles'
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
        <p className="text-muted-foreground">
          Not assessed: your profile has no facts yet, and an assessment cites them as evidence.{' '}
          <Link to="/profile" className="text-primary">
            Add facts or read a CV
          </Link>
          .
        </p>
      ) : (
        <p className="text-muted-foreground">
          Not assessed yet: the AI judges the fit from its reading of the posting, and this one isn’t read. New jobs
          that pass your title filter are read after each sync.
        </p>
      )
    case 'none':
      return (
        <>
          <p className="text-muted-foreground">
            Not assessed yet. New jobs that pass your rules are assessed after they are read; this one can be assessed
            now.
          </p>
          <AssessButton job={job} label="Assess fit" />
        </>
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
function AssessButton({ job, label, quiet }: { job: JobDetail; label: string; quiet?: boolean }) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const estimate = useQuery({
    // Not under jobsKey: refreshing the job after an assessment must not
    // ask for a new estimate
    queryKey: ['assess-estimate', job.id],
    queryFn: () => estimateFit(job.id),
    enabled: asking,
    gcTime: 0,
    retry: false,
  })
  // An assessment still running from a moment ago: a second click pays twice
  const running = useIsMutating({ mutationKey: ['assess', job.id] }) > 0
  const assess = useMutation({
    mutationKey: ['assess', job.id],
    mutationFn: () => assessFit(job.id),
    // The page, the card in the feed and the facets all change
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobsKey }),
    onSuccess: () => setAsking(false),
  })

  if (!asking) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(quiet ? cn(BTN, BTN_SM) : cn(BTN, AI_BTN), 'inline-flex items-center gap-1.5 self-start')}
          disabled={running}
          onClick={() => setAsking(true)}
        >
          {/* The AI's mark on every action that calls the model */}
          <Sparkles className="size-3.5" aria-hidden />
          {running ? 'Assessing…' : label}
        </button>
        {assess.isError && (
          <span role="alert" className="text-sm text-bad">
            {assessError(assess.error)}
          </span>
        )}
      </div>
    )
  }
  const e = estimate.data
  const left = e ? e.budgetUsd - e.spentThisMonthUsd : 0
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border px-4 py-3 text-sm">
      {estimate.isPending ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the cost…
        </p>
      ) : estimate.isError ? (
        <p role="alert" className="text-bad">
          {assessError(estimate.error)}
        </p>
      ) : (
        <p>
          One model call: about <b className="font-semibold tabular-nums">{usd(e!.estimatedCostUsd)}</b>
          <span className="text-muted-foreground"> at most</span>. This month:{' '}
          <span className="tabular-nums">
            {usd(e!.spentThisMonthUsd)} of {usd(e!.budgetUsd)}
          </span>
          .
        </p>
      )}
      {e && left <= 0 && (
        <p role="alert" className="text-bad">
          This month’s AI budget is spent. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.
        </p>
      )}
      {assess.isError && (
        <p role="alert" className="text-bad">
          {assessError(assess.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(BTN, AI_BTN)}
          disabled={!e || left <= 0 || running}
          onClick={() => assess.mutate()}
        >
          {assess.isPending ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Assessing…
            </span>
          ) : (
            'Assess'
          )}
        </button>
        <button type="button" className={LINK_BTN} disabled={assess.isPending} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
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
  if (!(err instanceof ApiError)) return 'Could not reach the API. Nothing was spent.'
  switch (err.code) {
    case 'budget_exceeded':
      return `${err.message}. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.`
    case 'ai_not_configured':
      return 'AI is off: set AI_INTERNAL_TOKEN in .env, and AI_PROVIDER=openai for a real model.'
    case 'ai_unavailable':
      return 'The AI service is not running. Start it with pnpm dev:ai and try again.'
    case 'ai_timeout':
      return 'The AI service took too long. Try again in a minute.'
    case 'assessment_running':
      return 'This job is being assessed already: the result appears here when it’s done.'
    case 'job_not_extracted':
    case 'profile_no_facts':
      return err.message
    default:
      return `The assessment failed (${err.message}). Try again.`
  }
}
