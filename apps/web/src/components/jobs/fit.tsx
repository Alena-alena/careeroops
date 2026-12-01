import { useState } from 'react'
import { formatDate, formatRange, workScope } from '@/lib/format'
import { MapPin } from 'lucide-react'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import type { FitVerdict, JobDetail, JobListItem, Match } from '@/lib/jobs'
import { CHIP, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// What code counted about a job's fit: the score, the location
// label, the rule that set it aside and the posting's skills. Shared by the
// feed card and the job page.

const SCORE_TIP =
  'Fit score 0–100, counted by code: the skills the posting names that you have (weighted by your level), its location against your countries and its work format against yours. The AI verdict next to it is a separate judgement of the whole posting.'

// The prototype colours the score by the AI verdict; before there is one it
// goes by the score itself. A job a rule set aside is grey until assessed.
function band(match: Match, verdict?: FitVerdict): 'ready' | 'stretch' | 'not_yet' | 'low' {
  if (verdict) return verdict
  if (match.filteredBy) return 'low'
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
        tone === 'ready' ? 'text-ok' : tone === 'stretch' ? 'text-warn' : tone === 'not_yet' ? 'text-bad' : 'text-faint',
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

// Why a rule set the job aside, as a pill beside the location. The
// location rule already shows as "Outside your countries"; this names the
// role rule, the other one, and what setting a job aside means
export function RuleNote({ job, match }: { job: JobListItem; match: Match }) {
  if (match.filteredBy !== 'role') return null
  return (
    <IconTip
      label={`“${job.title}” matches none of your target roles, so it stays out of Worth applying and the AI doesn’t assess it on its own. Target roles are in your profile.`}
    >
      <span tabIndex={0} className={cn(PILL, 'cursor-help bg-warn-bg text-warn')}>
        Not one of your target roles
      </span>
    </IconTip>
  )
}

// The job page's location: which of my countries fits and from where the
// job can be done ("Poland fits · remote, EU"), or why it doesn't
export function LocationLine({
  job,
  match,
  countries,
}: {
  job: Pick<JobListItem, 'locationRaw'> & { reading?: JobDetail['reading'] }
  match: Match
  countries: string[]
}) {
  if (!match.location) return null
  const scope = workScope(job)
  const r = job.reading?.data
  const named = [...(r?.allowed_countries ?? []), ...(job.locationRaw?.split(' · ')[1]?.split(', ') ?? [])].map((c) =>
    c.toLowerCase(),
  )
  const mine = countries.filter((c) => named.includes(c.toLowerCase()))
  const label =
    match.location === 'fits'
      ? `${(mine.length ? mine : countries.length === 1 ? countries : []).join(', ') || 'Location'} fits`
      : match.location === 'no'
        ? 'Outside your countries'
        : 'Location unclear'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium',
        match.location === 'fits' ? 'text-ok' : match.location === 'no' ? 'text-bad' : 'text-warn',
      )}
      title={job.locationRaw ?? undefined}
    >
      <MapPin className="size-3.5" aria-hidden />
      {label}
      {scope && <span className="font-normal text-muted-foreground">· {scope}</span>}
    </span>
  )
}

// The chips shown before "+N more"
const SHOWN = 8

// The prototype's requirements row: "2 of 5" in front, a chip per skill, the
// main gap marked. Strong is a match, some half of one, learning a gap.
// `assessed`: the AI's verdict names the main gap (MustHaves), from the
// whole posting; this row then shows the skills without a second one
// `shown`: chips before "+N more" (fewer on a feed card)
export function SkillsRow({ match, assessed, shown = SHOWN }: { match: Match; assessed?: boolean; shown?: number }) {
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
      {/* Assessed, the AI's must-haves are the count: this row only lists
          the skills the posting names, so two numbers don't compete */}
      {assessed ? (
        <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
          Skills it names
          <SkillLegend />
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <b className="font-semibold text-foreground">
            {have} of {skills.length}
          </b>{' '}
          skills{gap ? '' : ' · no gaps'}
          <SkillLegend />
        </span>
      )}
      {(all ? skills : skills.slice(0, shown)).map((s) =>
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
      {skills.length > shown && (
        <button
          type="button"
          aria-expanded={all}
          className="-mx-1 inline-flex min-h-6 items-center px-1 text-[12.5px] text-primary hover:underline"
          onClick={() => setAll(!all)}
        >
          {all ? 'Show less' : `+${skills.length - shown} more`}
        </button>
      )}
    </div>
  )
}

// What the marks on a skill chip mean
function SkillLegend() {
  return (
    <InfoTip label="What the marks mean">
      ✓ strong in your profile · ½ some · – not in your skills (or only learning). Counted by code from the skills
      the posting names; the AI’s must-haves above read the whole posting.
    </InfoTip>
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
