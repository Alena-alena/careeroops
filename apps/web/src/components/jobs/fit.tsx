import { useState } from 'react'
import { formatDate, formatRange } from '@/lib/format'
import type { FitVerdict, JobListItem, Match } from '@/lib/jobs'
import { CHIP, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// What code counted about a job's fit: the score, the location
// label, the rule that set it aside and the posting's skills. Shared by the
// feed card and the job page.

const SCORE_TIP =
  'Fit score 0–100, counted by code: the skills the posting names that you have (weighted by your level), its location against your countries and its work format against yours. The AI verdict next to it is a separate judgement of the whole posting.'

// The prototype colours the score by the AI verdict; before there is one it
// goes by the score itself. A job a rule set aside is grey.
function band(match: Match, verdict?: FitVerdict): 'ready' | 'stretch' | 'low' {
  if (match.filteredBy) return 'low'
  if (verdict) return verdict === 'not_yet' ? 'low' : verdict
  return match.score >= 70 ? 'ready' : match.score >= 40 ? 'stretch' : 'low'
}

// The prototype's .score: the number in the heading font in a ring of its colour
export function FitScore({ match, verdict }: { match: Match; verdict?: FitVerdict }) {
  const tone = band(match, verdict)
  return (
    <span
      title={SCORE_TIP}
      aria-label={`Fit score ${match.score} of 100`}
      className={cn(
        'inline-flex items-baseline gap-[3px] rounded-[10px] border-[1.5px] border-current px-2.5 py-[3px] tabular-nums',
        tone === 'ready' ? 'text-ok' : tone === 'stretch' ? 'text-warn' : 'text-faint',
      )}
    >
      <b className="font-heading text-xl leading-[1.15]">{match.score}</b>
      <small className="text-[11px] text-faint">fit</small>
    </span>
  )
}

// Exceptions only, as in the prototype: a pill when the location is off or
// unclear, none when it fits
export function LocationPill({ match }: { match: Match }) {
  if (match.location === 'no') return <span className={cn(PILL, 'bg-bad-bg text-bad')}>Outside your countries</span>
  if (match.location === 'unclear') return <span className={cn(PILL, 'bg-warn-bg text-warn')}>Location unclear</span>
  return null
}

// The prototype's .aisum.rule: why a rule set the job aside
export function RuleNote({ job, match }: { job: JobListItem; match: Match }) {
  if (!match.filteredBy) return null
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border bg-muted px-[13px] py-2.5">
      <span className="inline-flex items-center gap-[5px] text-[11px] font-bold tracking-[.05em] whitespace-nowrap text-muted-foreground uppercase">
        <Funnel /> Filtered by a rule
      </span>
      <p className="text-foreground">
        {match.filteredBy === 'location'
          ? `${job.locationRaw ?? 'Its location'}: none of the countries in your profile.`
          : `“${job.title}” is none of your target roles.`}
      </p>
    </div>
  )
}

// The chips shown before "+N more"
const SHOWN = 8

// The prototype's requirements row: "2 of 5" in front, a chip per skill, the
// main gap marked. Strong is a match, some half of one, learning a gap.
// `assessed`: the AI's verdict names the main gap (MustHaves), from the
// whole posting; this row then shows the skills without a second one
export function SkillsRow({ match, assessed }: { match: Match; assessed?: boolean }) {
  const { skills } = match
  // "+11 more" opens the rest in place; a long posting stays short until asked
  const [all, setAll] = useState(false)
  if (!skills.length) {
    return <span className="text-[13px] text-faint">No skills from the dictionary found in this posting.</span>
  }
  const have = skills.filter((s) => s.level === 'strong' || s.level === 'some').length
  // The first skill I lack, else the first I'm only learning
  const gap = assessed ? undefined : (skills.find((s) => !s.level) ?? skills.find((s) => s.level === 'learning'))
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">
        <b className="font-semibold text-foreground">
          {have} of {skills.length}
        </b>{' '}
        skills{gap || assessed ? '' : ' · no gaps'}
      </span>
      {(all ? skills : skills.slice(0, SHOWN)).map((s) =>
        s === gap ? (
          <span key={s.name} className={cn(CHIP, 'bg-warn-bg font-semibold text-warn')} title="Main gap">
            – {s.name} <small className="font-medium opacity-85">main gap</small>
          </span>
        ) : (
          <span
            key={s.name}
            className={cn(CHIP, s.level === 'strong' && 'bg-ok-bg text-ok')}
            title={s.level ? `You: ${s.level}` : 'Not in your skills'}
          >
            {s.level === 'strong' ? '✓' : s.level === 'some' ? '½' : '–'} {s.name}
          </span>
        ),
      )}
      {skills.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          className="text-[12.5px] text-primary hover:underline"
          onClick={() => setAll(!all)}
        >
          {all ? 'Show less' : `+${skills.length - SHOWN} more`}
        </button>
      )}
    </div>
  )
}

function Funnel() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 5h18l-7 8v6l-4 2v-8z" />
    </svg>
  )
}

// The pay as the posting writes it, then per year in my currency at the
// latest ECB rate, when that says something new (another currency or
// period). The rate's day is in the tooltip: amounts move with it.
export function PayLine({ match }: { match: Match }) {
  const s = match.salary
  if (!s) return null
  const written = formatRange(s.min, s.max, s.currency, s.period)
  const mine = s.inMyCurrency
  const converted =
    mine && (mine.currency !== s.currency || s.period !== 'year')
      ? `≈ ${formatRange(mine.min, mine.max, mine.currency, 'year')}`
      : null
  return (
    <span className="text-[13.5px] text-foreground">
      <b className="font-semibold">{written}</b>
      {converted && (
        <span
          className="text-muted-foreground"
          title={
            mine?.rateDate
              ? `Per year, at the European Central Bank rate of ${formatDate(mine.rateDate)}`
              : 'Per year: 220 working days of 8 hours'
          }
        >
          {' · '}
          {converted}
        </span>
      )}
      {!mine && (
        <span className="text-faint" title="The European Central Bank publishes no rate for this currency">
          {' · '}no exchange rate
        </span>
      )}
    </span>
  )
}

// Exceptions only: a pill when even the top of the pay is below my minimum
// for the role the title matched
export function BelowMinPill({ match }: { match: Match }) {
  if (!match.belowMin) return null
  return (
    <span
      className={cn(PILL, 'bg-warn-bg text-warn')}
      title="Even the top of the range, in your currency at today’s rate, is under the minimum of this target role in your profile"
    >
      Below your minimum
    </span>
  )
}
