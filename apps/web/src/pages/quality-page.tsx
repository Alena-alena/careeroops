import { useEffect, type ReactNode } from 'react'
import { EmptyState } from '@/components/empty-state'
import { useQuery } from '@tanstack/react-query'
import { FlaskConical, MessageSquareText } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { InfoTip } from '@/components/info-tip'
import { PageTitle } from '@/components/page-title'
import { MyVerdict, VerdictPill } from '@/components/jobs/verdict'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/format'
import {
  AGREEMENT_GOAL,
  fetchAiStats,
  READING_FIELDS,
  READING_GOAL,
  readingScore,
  statsKey,
  TASK_NAMES,
  type AiStats,
} from '@/lib/stats'
import { usd } from '@/lib/suggestions'
import { BTN, BTN_ON, CARD, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

const pct = (x: number) => `${Math.round(x * 100)}%`

// The AI's report card (M7), the prototype's three blocks, one question
// each: does it judge jobs as I do, does it read postings correctly, what
// does it cost. Each shows one main number, whether it is good enough, the
// detail behind it and what to do next.
export function QualityPage() {
  const stats = useQuery({ queryKey: statsKey, queryFn: fetchAiStats })
  const s = stats.data
  // "What it went on", from the box before an AI call: to the cost, once
  // the numbers are in
  const { hash } = useLocation()
  useEffect(() => {
    if (s && hash === '#cost') document.getElementById('cost')?.scrollIntoView({ block: 'start' })
  }, [s, hash])
  const empty =
    s && !s.agreement.rated && !s.cost.byTask.length && !s.reading && !Object.values(s.agreement.verdicts).some(Boolean)

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-1.5">
        <PageTitle title="AI quality" />
        <p className="flex items-center gap-1.5 text-muted-foreground">
          The AI’s report card: is it right, and what does it cost?
          <InfoTip label="How to read this page">
            The AI does three jobs here: it reads your CV into facts, reads each posting into fields, and compares the
            two to give a verdict. Each can be wrong, and each costs money. Come here after changing a prompt, or when
            verdicts start to feel off.
          </InfoTip>
        </p>
      </div>
      {stats.isPending ? (
        <div className="flex flex-col gap-4" aria-hidden>
          <Skeleton className="h-48 rounded-lg" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-56 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        </div>
      ) : stats.isError ? (
        <div role="alert" className={cn(CARD, 'items-center py-11 text-center text-muted-foreground')}>
          <b className="text-foreground">The AI statistics didn’t load</b>
          <button type="button" className="text-primary" onClick={() => stats.refetch()}>
            Try again
          </button>
        </div>
      ) : empty ? (
        <div className={cn(CARD, 'items-center py-11 text-center text-muted-foreground')}>
          <b className="text-foreground">Nothing to report yet</b>
          <p className="max-w-[60ch]">
            The first numbers appear once the AI has read a posting or assessed a job. To see agreement, open
            assessed jobs and press Agree or Disagree; {s.agreement.minRated} ratings give a number you can trust.
          </p>
          <Link to="/feed" className="text-primary">
            Go to the feed
          </Link>
        </div>
      ) : (
        <>
          <Agreement s={s!} />
          {/* Always as tall as each other */}
          <div className="grid items-stretch gap-4 lg:grid-cols-2">
            <Reading s={s!} />
            <Cost s={s!} />
          </div>
        </>
      )}
    </div>
  )
}

function Section({ id, title, badge, info, children }: { id?: string; title: string; badge: ReactNode; info?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className={cn(CARD, 'scroll-mt-4 gap-4')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[17px]">{title}</h2>
          {info && <InfoTip label={`About: ${title}`}>{info}</InfoTip>}
        </div>
        {badge}
      </div>
      {children}
    </section>
  )
}

function Big({ value, children }: { value: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="font-heading text-[34px] leading-none font-bold tabular-nums">{value}</span>
      <span className="text-muted-foreground">{children}</span>
    </div>
  )
}

function Next({ children }: { children: ReactNode }) {
  return (
    // At the bottom: blocks side by side are as tall as each other
    <p className="mt-auto rounded-[10px] border-l-[3px] border-primary bg-accent px-3.5 py-2.5 text-[14px] text-foreground">
      <b className="font-semibold">What to do next:</b> {children}
    </p>
  )
}

const goodPill = (text: string) => <span className={cn(PILL, 'bg-ok-bg text-ok')}>{text}</span>
const warnPill = (text: string) => <span className={cn(PILL, 'bg-warn-bg text-warn')}>{text}</span>
const plainPill = (text: string) => <span className={cn(PILL, 'bg-muted text-muted-foreground')}>{text}</span>

function Agreement({ s }: { s: AiStats }) {
  const a = s.agreement
  const assessed = a.verdicts.ready + a.verdicts.stretch + a.verdicts.not_yet
  const badge = !a.rated
    ? plainPill('No ratings yet')
    : !a.reliable
      ? plainPill('Small sample')
      : a.rate! >= AGREEMENT_GOAL
        ? goodPill(`Good · goal is ${pct(AGREEMENT_GOAL)} or more`)
        : warnPill(`Needs attention · goal is ${pct(AGREEMENT_GOAL)}`)
  return (
    <Section title="Does the AI judge jobs the way I do?" badge={badge}>
      {a.rated ? (
        <>
          <Big value={pct(a.rate!)}>
            You agreed with {a.agreed} of {a.rated} verdicts you rated.
            {!a.reliable && ` Below ${a.minRated} ratings this number is not reliable yet.`}
          </Big>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${a.agreed} agreed, ${a.rated - a.agreed} disagreed`}>
            <i className="bg-ok" style={{ width: pct(a.agreed / a.rated) }} />
            <i className="bg-warn" style={{ width: pct((a.rated - a.agreed) / a.rated) }} />
          </div>
        </>
      ) : (
        <EmptyState
          icon={MessageSquareText}
          title="No ratings yet"
          action={
            assessed > 0 && (
              <Link to="/feed?fit=ready&fit=stretch&fit=not_yet" className={cn(BTN, BTN_ON, 'no-underline')}>
                Rate assessed jobs
              </Link>
            )
          }
        >
          {assessed
            ? `The AI has assessed ${assessed} jobs. Open a few you know well and press Agree or Disagree: after ${a.minRated} ratings this shows how often it judges as you do.`
            : 'Nothing is assessed yet. Verdicts appear on new jobs after a sync.'}
        </EmptyState>
      )}
      {assessed > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-muted-foreground">
          Latest verdicts:
          <span className="inline-flex items-center gap-1"><VerdictPill verdict="ready" /> {a.verdicts.ready}</span>
          <span className="inline-flex items-center gap-1"><VerdictPill verdict="stretch" /> {a.verdicts.stretch}</span>
          <span className="inline-flex items-center gap-1"><VerdictPill verdict="not_yet" /> {a.verdicts.not_yet}</span>
        </div>
      )}
      {a.disagreements.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-[15px] font-semibold">
            Where you disagreed · {a.rated - a.agreed} {a.rated - a.agreed === 1 ? 'verdict' : 'verdicts'}
            {a.rated - a.agreed > a.disagreements.length && `, latest ${a.disagreements.length} shown`}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <thead className="text-[12px] tracking-[.05em] text-faint uppercase">
                <tr>
                  <th className="py-1.5 pr-3 font-semibold">Job</th>
                  <th className="py-1.5 pr-3 font-semibold">AI said</th>
                  <th className="py-1.5 pr-3 font-semibold">I think</th>
                  <th className="py-1.5 font-semibold">My comment</th>
                </tr>
              </thead>
              <tbody>
                {a.disagreements.map((d) => (
                  <tr key={d.assessmentId} className="border-t align-top">
                    <td className="py-2 pr-3">
                      <Link to={`/feed/${d.jobId}`} className="text-primary">
                        {d.title}
                      </Link>
                      <div className="text-[12.5px] text-faint">
                        {d.company} · {d.promptVersion} · {formatDate(d.at)}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <VerdictPill verdict={d.aiVerdict} />
                    </td>
                    <td className="py-2 pr-3">
                      <MyVerdict verdict={d.myVerdict} />
                    </td>
                    <td className="py-2 text-muted-foreground">{d.comment ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {a.rated > 0 && <Next>
        {!a.reliable
            ? `rate ${a.minRated - a.rated} more verdicts before reading much into this number.`
            : a.rate! >= AGREEMENT_GOAL
              ? 'nothing urgent. Keep rating new verdicts now and then, so a change in quality shows up here.'
              : 'read the disagreements above and look for one pattern (a kind of experience it undervalues, a level it misjudges). Change the assess_fit prompt for that one thing, re-run those jobs, and check that agreement goes up.'}
      </Next>}
    </Section>
  )
}

function Reading({ s }: { s: AiStats }) {
  const r = s.reading
  if (!r) {
    return (
      <Section title="Does it read postings correctly?" badge={plainPill('No eval run')}>
        <EmptyState icon={FlaskConical} title="No eval run yet">
          No eval run with the model is saved yet. Run <code>pnpm --filter @careeroops/api eval</code> to measure how
          well it reads postings.
        </EmptyState>
        <Next>
          run <code>pnpm --filter @careeroops/api eval --model</code>: it reads the hand-labelled postings in{' '}
          <code>apps/api/eval/jobs.jsonl</code> and saves the result here, for about a cent.
        </Next>
      </Section>
    )
  }
  const score = readingScore(r.fields)
  const fields = READING_FIELDS.map(([label, value]) => ({
    label,
    value: value(r.fields),
    baseline: r.baseline ? value(r.baseline) : null,
  }))
  const weakest = [...fields].sort((x, y) => x.value - y.value)[0]
  return (
    <Section
      title="Does it read postings correctly?"
      info={
        <>
          A fixed test set of postings you labelled by hand, read by {r.model ?? 'the model'} with{' '}
          {r.promptVersion ?? 'the current prompt'} on {formatDate(r.at)}
          {r.costUsd !== null && ` for ${usd(r.costUsd)}`}. The tick on each bar is the baseline without AI. The
          number changes only when the reading prompt or the set changes.
        </>
      }
      badge={
        score >= READING_GOAL
          ? goodPill(`Good · goal is ${pct(READING_GOAL)} or more`)
          : warnPill(`Needs attention · goal is ${pct(READING_GOAL)}`)
      }
    >
      <Big value={pct(score)}>
        of fields match your labels on {r.postings} postings you labelled by hand.
      </Big>
      {/* One number per row; the baseline without AI is a tick on the bar */}
      <div className="flex flex-col gap-3.5">
        {fields.map((f) => (
          <div key={f.label} className="grid grid-cols-[130px_minmax(0,1fr)_44px] items-center gap-3 text-[13.5px]">
            <span>{f.label}</span>
            <div className="relative h-2 rounded-full bg-muted">
              <i className={cn('block h-full rounded-full', f.value < 0.8 ? 'bg-warn' : 'bg-ok')} style={{ width: pct(f.value) }} />
              {f.baseline !== null && (
                <i
                  aria-hidden
                  title={`Without AI: ${pct(f.baseline)}`}
                  className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground/45"
                  style={{ left: `calc(${pct(f.baseline)} - 1px)` }}
                />
              )}
            </div>
            <span className="text-right tabular-nums">
              {pct(f.value)}
              {f.baseline !== null && <span className="sr-only">, without AI {pct(f.baseline)}</span>}
            </span>
          </div>
        ))}
      </div>
      <Next>
        {weakest.value >= 0.8
          ? 'nothing urgent. Run the eval again after you change the reading prompt, and compare.'
          : `“${weakest.label}” is the weak spot (${pct(weakest.value)}). Add a few postings like the ones it misses to eval/jobs.jsonl before touching the prompt, then run the eval again.`}
      </Next>
    </Section>
  )
}

function Cost({ s }: { s: AiStats }) {
  const c = s.cost
  const used = c.budgetUsd ? c.spentThisMonthUsd / c.budgetUsd : 0
  const max = Math.max(...c.byTask.map((t) => t.monthCostUsd), 0.000001)
  const calls = c.byTask.reduce((n, t) => n + t.calls, 0)
  const failed = c.byTask.reduce((n, t) => n + t.failed, 0)
  const biggest = [...c.byTask].sort((x, y) => y.monthCostUsd - x.monthCostUsd)[0]
  return (
    <Section
      id="cost"
      title="What does it cost?"
      info={
        <>
          Checked before every AI call against LLM_MONTHLY_BUDGET_USD. When it runs out, calls stop until the 1st of
          next month: new jobs are saved but not read or assessed. All time: {calls} calls, {failed} failed.
        </>
      }
      badge={used < 0.8 ? goodPill('Within budget') : warnPill('Budget almost used')}>
      <Big value={usd(c.spentThisMonthUsd)}>spent this month.</Big>
      {c.byTask.length > 0 && (
        <div className="flex flex-col gap-3.5">
          {c.byTask.map((t) => (
            <div
              key={t.task}
              className="grid grid-cols-[130px_minmax(0,1fr)_72px] items-center gap-x-3 gap-y-0.5 text-[13.5px]"
              title={t.avgCostUsd !== null ? `${t.task}: ${usd(t.avgCostUsd)} a call` : t.task}
            >
              <span>{TASK_NAMES[t.task] ?? t.task}</span>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <i className="block h-full bg-primary" style={{ width: pct(t.monthCostUsd / max) }} />
              </div>
              <span className="text-right whitespace-nowrap tabular-nums">{usd(t.monthCostUsd)}</span>
              {/* What the cost is made of: many cheap calls, or a few dear ones */}
              <span className="col-start-2 col-span-2 text-[12.5px] text-faint tabular-nums">
                {t.monthCalls} {t.monthCalls === 1 ? 'call' : 'calls'} this month
                {t.avgCostUsd !== null && ` · about ${usd(t.avgCostUsd)} each`}
              </span>
            </div>
          ))}
        </div>
      )}
      {c.byDay.length > 0 && <Days days={c.byDay} />}
      <div className="flex flex-col gap-1.5">
        <span className="text-[14px]">
          Monthly budget{' '}
          <b className="tabular-nums">
            {usd(c.spentThisMonthUsd)} of {usd(c.budgetUsd)}
          </b>
        </span>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <i className={cn('block h-full', used < 0.8 ? 'bg-ok' : 'bg-warn')} style={{ width: pct(Math.min(1, used)) }} />
        </div>
      </div>
      <Next>
        {used >= 0.8
          ? 'the budget is nearly used. Raise LLM_MONTHLY_BUDGET_USD in .env, or lower EXTRACT_MAX_PER_RUN and ASSESS_MAX_PER_RUN so fewer jobs are read and assessed each sync.'
          : biggest
            ? `nothing. ${TASK_NAMES[biggest.task] ?? biggest.task} costs the most this month${biggest.task === 'parse_cv' ? '' : ', which is expected: it runs on new jobs after every sync'}.`
            : 'nothing: no calls yet this month.'}
      </Next>
    </Section>
  )
}

// This month day by day, newest first: a jump in the balance is one of these
// days, and its tasks say what ran (usually reading new jobs after a sync)
function Days({ days }: { days: AiStats['cost']['byDay'] }) {
  const max = Math.max(...days.map((d) => d.totalUsd), 0.000001)
  return (
    <details className="group flex flex-col gap-2 text-[13.5px]" open={days.length <= 3}>
      <summary className="cursor-pointer text-muted-foreground select-none">By day this month</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {days.map((d) => (
          <li key={d.day} className="grid grid-cols-[130px_minmax(0,1fr)_72px] items-center gap-x-3 gap-y-0.5">
            <span>{formatDate(d.day)}</span>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <i className="block h-full bg-primary" style={{ width: pct(d.totalUsd / max) }} />
            </div>
            <span className="text-right tabular-nums">{usd(d.totalUsd)}</span>
            <span className="col-start-2 col-span-2 text-[12.5px] text-faint">
              {d.byTask
                .map((t) => `${TASK_NAMES[t.task] ?? t.task} ${usd(t.costUsd)} (${t.calls} ${t.calls === 1 ? 'call' : 'calls'})`)
                .join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
