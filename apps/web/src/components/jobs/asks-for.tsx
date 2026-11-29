import { PayLine } from '@/components/jobs/fit'
import { formatDate } from '@/lib/format'
import { LEVEL_NAMES, ROLE_FAMILIES, WORK_MODE_NAMES, type JobDetail, type Reading } from '@/lib/jobs'
import type { Skill } from '@/lib/profile'
import { CARD, CHIP } from '@/lib/styles'
import { cn } from '@/lib/utils'

// A skill name as two spellings are compared: "React.js", "react js" and
// "React" are one, "Node.js" and "Node" too
const key = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.?js$/, '')
    .replace(/[^a-z0-9+#]/g, '')

// The prototype's "What the job asks for": what the model read out of the
// posting (M6), marked as such. Each requirement is a group of
// alternatives ("React or Vue"); the one I have is green, so a group I can
// meet shows at a glance.
export function AsksFor({ job, skills }: { job: JobDetail; skills: Skill[] }) {
  const reading = job.reading
  if (!reading) {
    return (
      <section className={CARD}>
        <h2 className="text-[17px]">What the job asks for</h2>
        <p className="text-muted-foreground">
          Not read yet. The AI reads new jobs that pass your title filter after each sync.
        </p>
      </section>
    )
  }
  const d = reading.data
  const mine = new Map(skills.map((s) => [key(s.name), s.level]))
  const name = <T extends string>(names: [T, string][], v: T) => names.find(([n]) => n === v)?.[1] ?? v
  const facts = [
    name(ROLE_FAMILIES, d.role_family),
    d.level.map((l) => name(LEVEL_NAMES, l)).join(' – '),
    d.work_mode === 'unstated' ? null : name(WORK_MODE_NAMES, d.work_mode),
    [...d.allowed_countries, ...d.allowed_regions].join(', ') || null,
  ].filter(Boolean)
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px]">What the job asks for</h2>
        <span className="text-[12px] font-bold tracking-[.05em] text-primary uppercase">Read by AI</span>
      </div>
      {d.summary && <p className="text-foreground">{d.summary}</p>}
      <p className="text-muted-foreground">{facts.join(' · ')}</p>
      {job.match?.salary && <PayLine match={job.match} />}
      <Groups title="Must have" groups={d.must_have} mine={mine} empty="No requirements list found." />
      {d.nice_to_have.length > 0 && <Groups title="Nice to have" groups={d.nice_to_have} mine={mine} />}
      <p className="text-[12.5px] text-faint">{note(reading)}</p>
    </section>
  )
}

function note(r: Reading): string {
  const fake = r.model === 'fake'
  return fake
    ? 'A placeholder from the fake AI provider: no model read this posting yet.'
    : `Read by ${r.model} (${r.promptVersion}) on ${formatDate(r.extractedAt)}. The AI can be wrong: the posting below is what counts.`
}

function Groups({
  title,
  groups,
  mine,
  empty,
}: {
  title: string
  groups: string[][]
  mine: Map<string, Skill['level']>
  empty?: string
}) {
  // Met: any alternative I know at "some" or better. Learning is a gap, as
  // in the fit score
  const knows = (s: string) => {
    const level = mine.get(key(s))
    return level === 'strong' || level === 'some'
  }
  const met = groups.filter((g) => g.some(knows)).length
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] text-muted-foreground">
        <b className="font-semibold text-foreground">{title}</b>
        {groups.length > 0 && ` · you have ${met} of ${groups.length}`}
      </span>
      {groups.length === 0 ? (
        <span className="text-[13px] text-faint">{empty}</span>
      ) : (
        <div className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <span key={group.join('|')} className={cn(CHIP, 'gap-1')}>
              {group.map((skill, i) => {
                const level = mine.get(key(skill))
                return (
                  <span key={skill} className="inline-flex items-center gap-1">
                    {i > 0 && <span className="text-faint">or</span>}
                    <span
                      className={cn(level && 'font-semibold text-ok', level === 'learning' && 'text-warn')}
                      title={level ? `You: ${level}` : 'Not in your skills'}
                    >
                      {level && level !== 'learning' ? '✓ ' : ''}
                      {skill}
                    </span>
                  </span>
                )
              })}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
