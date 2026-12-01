import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ListChecks, Loader2, Pencil, Plus, Target, Trash2, Wrench } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { useBlocker, useLocation } from 'react-router'
import { toast } from 'sonner'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { PageTitle } from '@/components/page-title'
import { CompletenessCard } from '@/components/profile/completeness-card'
import { ContactCard } from '@/components/profile/contact-card'
import { CvsCard } from '@/components/profile/cvs-card'
import { SuggestionsCard } from '@/components/profile/suggestions-card'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import {
  completeness,
  COUNTRIES,
  FACT_KINDS,
  fetchProfile,
  fetchSkills,
  LEVELS,
  profileKey,
  ROLE_LEVELS,
  saveProfile,
  skillHints,
  skillsKey,
  WORK_MODES,
  type Fact,
  type FactKind,
  type Profile,
  type Skill,
  type SkillEntry,
  type SkillLevel,
  type TargetRole,
} from '@/lib/profile'
import { jobsKey } from '@/lib/jobs'
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM, CARD, CHIP, ICON_BTN, INPUT, PILL, SEG, SEG_ITEM, SEG_ON, SELECT } from '@/lib/styles'
import { syncedAt } from '@/lib/format'
import { cn } from '@/lib/utils'

// The same key as the API's skillKey: case, spaces, dots, hyphens don't
// make another skill
const skillKey = (text: string) => text.toLowerCase().replace(/[\s.\-_/]+/g, '')

// The dictionary name of a skill as typed, as the API will store it
function useNormalize(dictionary: SkillEntry[] | undefined) {
  return useMemo(() => {
    const byKey = new Map<string, string>()
    for (const { name, aliases } of dictionary ?? []) {
      for (const spelling of [name, ...aliases]) byKey.set(skillKey(spelling), name)
    }
    return (text: string) => {
      const trimmed = text.trim().replace(/\s+/g, ' ')
      return byKey.get(skillKey(trimmed)) ?? trimmed
    }
  }, [dictionary])
}

type Dialog =
  | { type: 'role'; index: number | null }
  | { type: 'skill' }
  | { type: 'skillEdit'; name: string }
  | { type: 'country' }
  | { type: 'fact'; index: number | null; kind?: FactKind }

// A skill's chip by its level, so the level reads at a glance: strong in
// the fit colour, some in the warm one, learning faint and outlined
const SKILL_TONE: Record<Profile['skills'][number]['level'], string> = {
  strong: 'bg-ok-bg text-ok font-semibold',
  some: 'bg-warn-bg text-warn',
  learning: 'border border-faint bg-transparent text-muted-foreground',
}
const SKILL_DOT: Record<Profile['skills'][number]['level'], string> = {
  strong: 'bg-ok',
  some: 'bg-warn',
  learning: 'border border-faint',
}

// A fact's kind: a coloured edge on the row and its name in that colour.
// Work in the primary green, what I made in violet, results in amber, the
// rest quiet. The row itself stays white, so skill chips read on it
const FACT_TONE: Record<FactKind, { edge: string; text: string }> = {
  role: { edge: 'border-l-primary', text: 'text-primary' },
  project: { edge: 'border-l-ai', text: 'text-ai' },
  achievement: { edge: 'border-l-warn-edge', text: 'text-warn' },
  education: { edge: 'border-l-faint', text: 'text-muted-foreground' },
  certification: { edge: 'border-l-faint', text: 'text-muted-foreground' },
  language: { edge: 'border-l-faint', text: 'text-muted-foreground' },
}

// How long after the last change the profile saves itself
const AUTOSAVE_MS = 800

// The prototype's short amounts: €75k, €62.5k
const money = (n: number | null, currency: Profile['currency']) => {
  if (n === null) return '—'
  const sign = currency === 'USD' ? '$' : '€'
  if (n < 1000) return `${sign}${n}`
  const thousands = +(n / 1000).toFixed(1)
  return thousands < 1000 ? `${sign}${thousands}k` : `${sign}${+(n / 1_000_000).toFixed(2)}m`
}

export function ProfilePage() {
  const queryClient = useQueryClient()
  const profile = useQuery({ queryKey: profileKey, queryFn: fetchProfile })
  const dictionary = useQuery({ queryKey: skillsKey, queryFn: fetchSkills, staleTime: Infinity })
  const normalize = useNormalize(dictionary.data)
  // A link to a part of the profile (a resume's "add your contact" goes to
  // #contact): scrolled to once the profile has rendered
  const { hash } = useLocation()
  const loaded = Boolean(profile.data)
  useEffect(() => {
    if (!loaded || !hash) return
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' })
  }, [loaded, hash])

  // Edits gather in a draft, saved on their own a moment after the last
  // change (AUTOSAVE_MS) as one new version: I kept forgetting the button.
  // `base` is the saved profile the draft started from: the draft is
  // compared with it, not with the latest load, so a newer version loaded
  // in the background doesn't count as my change
  const [edit, setEdit] = useState<{ base: Profile; draft: Profile } | null>(null)
  const saved = profile.data
  const dirty = !!edit && JSON.stringify(edit.draft) !== JSON.stringify(edit.base)
  // The draft starts as the saved profile, and follows it while untouched.
  // React Query keeps the same object while the data is the same, so this
  // runs once per new version
  if (saved && (!edit || (!dirty && edit.base !== saved))) setEdit({ base: saved, draft: saved })

  const [dialog, setDialog] = useState<Dialog | null>(null)
  // The facts shown: all, or one kind
  const [factKind, setFactKind] = useState<FactKind | 'all'>('all')
  // The draft a save failed on: not sent again by itself (a stale version
  // or an outage would fail in a loop); a new change or Try again sends it
  const [failedOn, setFailedOn] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: saveProfile,
    // A refetch started before the save would land after it with the old
    // version, and the page would follow it
    onMutate: () => queryClient.cancelQueries({ queryKey: profileKey }),
    onSuccess: (next) => {
      queryClient.setQueryData(profileKey, next)
      setEdit({ base: next, draft: next })
      setFailedOn(null)
      // Seen wherever I am on the page: the header's status is out of view
      // once I scroll down
      // One toast, replaced by the next save: steady editing doesn't stack them
      toast.success('Profile saved', { id: 'profile-saved', description: 'The fit of every job is counted again', duration: 2500 })
      // Every job's fit was counted again for the new version
      void queryClient.invalidateQueries({ queryKey: jobsKey })
    },
    onError: (_err, sent) => setFailedOn(JSON.stringify(sent)),
  })

  // Autosave: a change is sent AUTOSAVE_MS after the last one, so a few
  // quick clicks (two work formats, a currency) are one save, one new
  // version and one recount of the fit
  const draftJson = edit ? JSON.stringify(edit.draft) : null
  // useMutation's mutate keeps one identity across renders
  const { mutate: send, isPending: sending } = save
  useEffect(() => {
    if (!edit || !dirty || sending || draftJson === failedOn) return
    const timer = setTimeout(() => send(edit.draft), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [edit, draftJson, dirty, sending, failedOn, send])

  // Leaving before a change is saved asks first: in the moment before the
  // autosave, while it runs, or after it failed
  const unsaved = dirty || save.isPending
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  // And so does a link inside the app, which beforeunload doesn't see
  const leaving = useBlocker(unsaved)

  if (profile.isPending || !edit) {
    if (profile.isError) {
      return (
        <Page>
          <PageTitle title="Profile" />
          <div role="alert" className={cn(CARD, 'items-center py-11 text-center text-muted-foreground')}>
            <b className="font-heading text-base text-bad">Could not load your profile</b>
            <p>The API did not answer. Nothing was changed.</p>
            <Button variant="outline" onClick={() => profile.refetch()}>
              Try again
            </Button>
          </div>
        </Page>
      )
    }
    return (
      <Page aria-label="Loading your profile">
        <PageTitle title="Profile" />
        <Skeleton className="h-40 rounded-lg" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56 rounded-lg" />
          <Skeleton className="h-56 rounded-lg" />
        </div>
      </Page>
    )
  }

  const p = edit.draft
  const set = (patch: Partial<Profile>) => setEdit({ ...edit, draft: { ...p, ...patch } })
  const fresh = p.version === 0 && !dirty
  const complete = completeness(p)
  const close = () => setDialog(null)

  return (
    <Page>
      {/* The prototype's .head */}
      <div className="flex items-end justify-between gap-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <PageTitle title="Profile" />
          <p className="text-muted-foreground">
            Everything the AI says about you comes from this page.{' '}
            {/* When, not a version number: the version is the app's business */}
            {fresh
              ? 'Not set up yet.'
              : `${p.updatedAt ? `Last changed ${syncedAt(p.updatedAt)}` : 'Saved'}${complete.missing.length ? '' : ' · complete'}`}
          </p>
        </div>
        {/* Saved on its own: the status, and a button only when a save failed */}
        <span role="status" className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
          {save.isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden /> Saving…
            </>
          ) : save.isError && draftJson === failedOn ? (
            <span className="text-bad">Not saved</span>
          ) : dirty ? (
            'Saving soon…'
          ) : fresh ? null : (
            <>
              <Check className="size-4 text-ok" aria-hidden /> All changes saved
            </>
          )}
        </span>
      </div>

      {save.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-bad-bg px-4 py-[11px] text-sm">
          <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
            <b className="text-bad">Your profile was not saved</b>
            <span>{save.error instanceof ApiError ? save.error.message : 'Could not reach the API. Your changes are still here.'}</span>
          </div>
          {save.error instanceof ApiError && ['profile_stale', 'unknown_fact'].includes(save.error.code) ? (
            <Button size="sm" variant="outline" onClick={() => { setEdit(null); setFailedOn(null); save.reset(); void profile.refetch() }}>
              Reload the saved profile
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => save.mutate(p)}>
              Try again
            </Button>
          )}
        </div>
      )}

      <CompletenessCard
        value={complete}
        onFix={(key) => {
          // Each missing item opens the dialog that adds it, or scrolls to its field
          if (key === 'role') setDialog({ type: 'role', index: null })
          else if (key === 'salary') {
            // The first role without pay; with none to fix, a new role
            const i = p.roles.findIndex((r) => r.minSalary == null && r.targetSalary == null)
            setDialog({ type: 'role', index: i < 0 ? null : i })
          }
          else if (key === 'skills') setDialog({ type: 'skill' })
          else if (key === 'country') setDialog({ type: 'country' })
          else if (key === 'workMode') document.getElementById('where-and-how')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          else setDialog({ type: 'fact', index: null, kind: key === 'experience' ? 'role' : key === 'language' ? 'language' : 'project' })
        }}
      />

      {/* Saved on its own, not with the profile: an upload is a file, not a
          profile change */}
      <CvsCard />
      <ContactCard
        work={
          // Saved with the profile, so locked while a save is on its way
          <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-3">
            <h3 id="where-and-how" className="text-[15px] font-semibold">Where and how I work</h3>
          <div className="flex flex-col gap-1.5 text-[13px]">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              Work format
              <InfoTip label="About work format">Hybrid and office only count in the countries below.</InfoTip>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WORK_MODES.map(([mode, label]) => {
                const on = p.workModes.includes(mode)
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={on}
                    className={cn(BTN_SM, on ? BTN_ON : BTN_PLAIN)}
                    onClick={() => set({ workModes: on ? p.workModes.filter((m) => m !== mode) : [...p.workModes, mode] })}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex flex-col gap-1.5 text-[13px]">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              Countries I can work from
              <InfoTip label="About countries">Remote jobs open to “EU”, “EEA” or “Europe” count as a fit.</InfoTip>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {p.countries.length === 0 && <span className="text-faint">None yet</span>}
              {p.countries.map((c) => (
                <span key={c} className={CHIP}>
                  {c}
                  <button type="button" className="text-primary" aria-label={`Remove ${c}`} onClick={() => set({ countries: p.countries.filter((x) => x !== c) })}>
                    ×
                  </button>
                </span>
              ))}
              <button type="button" className={cn(BTN_SM, BTN_PLAIN)} onClick={() => setDialog({ type: 'country' })}>
                + Add country
              </button>
            </div>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
            Salary currency, for all roles
            <select className={SELECT} value={p.currency} onChange={(e) => set({ currency: e.target.value as Profile['currency'] })}>
              <option value="EUR">Euro (€)</option>
              <option value="USD">US dollar ($)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
            Language of resume and letters
            <select className={SELECT} value={p.language} onChange={(e) => set({ language: e.target.value })}>
              <option>English</option>
            </select>
          </label>
          </fieldset>
        }
      />
      <SuggestionsCard dirty={dirty} />

      {/* Nothing is edited while a save is on its way: its answer replaces
          the draft, so a change made meanwhile would be lost */}
      <fieldset disabled={save.isPending} className="contents">
      {/* Roles I'm looking for */}
      <section className={CARD}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-[17px]">Roles I’m looking for</h2>
            <InfoTip label="About roles">
              The roles a job is matched against. Salary is set per role, because a switch into a new field can start
              lower. Amounts are a year, gross, in {p.currency === 'USD' ? 'US dollars' : 'euros'}; either can stay
              empty.
            </InfoTip>
          </div>
          <Button onClick={() => setDialog({ type: 'role', index: null })}>
            <Plus aria-hidden /> Add role
          </Button>
        </div>
        {p.roles.length ? (
          // A list, not a table: the title leads, the level is a pill and the
          // pay reads as words; a role with no pay offers to add it
          <ul className="flex flex-col divide-y rounded-[10px] border">
            {p.roles.map((role, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="font-semibold">{role.title}</b>
                    <span className={cn(PILL, 'bg-accent text-primary')}>{role.level}</span>
                  </div>
                  {role.note && <span className="text-[12.5px] text-faint">{role.note}</span>}
                </div>
                <div className="text-[13px] tabular-nums">
                  {role.minSalary === null && role.targetSalary === null ? (
                    <button type="button" className="text-primary hover:underline" onClick={() => setDialog({ type: 'role', index: i })} aria-label={`Add a salary for ${role.title}`}>
                      + Add salary
                    </button>
                  ) : (
                    <span className="text-muted-foreground">
                      {role.minSalary !== null && (
                        <>
                          from <b className="font-semibold text-foreground">{money(role.minSalary, p.currency)}</b>
                        </>
                      )}
                      {role.minSalary !== null && role.targetSalary !== null && ' · '}
                      {role.targetSalary !== null && (
                        <>
                          target <b className="font-semibold text-foreground">{money(role.targetSalary, p.currency)}</b>
                        </>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex gap-1">
                  <IconTip label="Edit role"><button type="button" className={ICON_BTN} onClick={() => setDialog({ type: 'role', index: i })} aria-label={`Edit role ${role.title}`}>
                    <Pencil className="size-4" aria-hidden />
                  </button></IconTip>
                  <IconTip label="Remove role"><button type="button" className={cn(ICON_BTN, 'hover:text-bad')} onClick={() => set({ roles: p.roles.filter((_, j) => j !== i) })} aria-label={`Remove role ${role.title}`}>
                    <Trash2 className="size-4" aria-hidden />
                  </button></IconTip>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Target} title="No target roles yet">
            Add the roles you’re looking for: the feed sets other titles aside, and the AI judges the fit against them.
          </EmptyState>
        )}
      </section>

      {/* Skills, the full width: a long list of chips needs the room */}
        <section className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[17px]">Skills</h2>
              <InfoTip label="About skills">
                Click a skill to change its level or remove it. The level changes the fit score: a required skill at
                “learning” counts as a gap, at “some” as a partial match.
              </InfoTip>
            </div>
            <Button onClick={() => setDialog({ type: 'skill' })}>
              <Plus aria-hidden /> Add skill
            </Button>
          </div>
          {p.skills.length ? (
            <>
              <div>
                {LEVELS.map(([level, label, hint]) => {
                  const chips = p.skills.filter((s) => s.level === level)
                  return (
                    // The prototype's .skgroup and .sklabel
                    <div key={level} className="grid grid-cols-[120px_minmax(0,1fr)] items-start gap-2.5 border-t py-2.5 first:border-t-0 first:pt-0">
                      <span className="flex flex-col text-[13.5px] font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <i aria-hidden className={cn('size-2.5 rounded-full', SKILL_DOT[level])} />
                          {label}
                        </span>
                        <small className="text-xs font-normal text-faint">{hint}</small>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {chips.length === 0 && <span className="text-sm text-faint">None</span>}
                        {chips.map((s) => (
                          <button
                            key={s.name}
                            type="button"
                            className={cn(CHIP, SKILL_TONE[level], 'hover:brightness-95')}
                            onClick={() => setDialog({ type: 'skillEdit', name: s.name })}
                            aria-label={`Edit ${s.name}, level ${label}`}
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
              <SkillHints skills={p.skills} />
            </>
          ) : (
            <EmptyState icon={Wrench} title="No skills yet">
              Add them with a level each: the fit score counts the skills a posting names that you have.
            </EmptyState>
          )}
        </section>

      {/* Facts about me: what an assessment cites as evidence */}
      <section className={CARD}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-[17px]">Facts about me</h2>
            <InfoTip label="About facts">
              The evidence behind every assessment: your past roles, projects, results, education and languages. A fact
              you write is used in your wording; the AI may quote it but never rewrites it.
            </InfoTip>
          </div>
          <Button onClick={() => setDialog({ type: 'fact', index: null })}>
            <Plus aria-hidden /> Add a fact
          </Button>
        </div>
        {p.facts.length > 0 && (
          // Tabs by kind, only the kinds I have
          <div className={SEG} role="group" aria-label="Show facts by kind">
            {(['all', ...FACT_KINDS.map(([k]) => k).filter((k) => p.facts.some((f) => f.kind === k))] as const).map((k) => {
              const n = k === 'all' ? p.facts.length : p.facts.filter((f) => f.kind === k).length
              const shown = factKind === k || (k === 'all' && !p.facts.some((f) => f.kind === factKind))
              return (
                <button key={k} type="button" aria-pressed={shown} className={cn(SEG_ITEM, shown && SEG_ON)} onClick={() => setFactKind(k)}>
                  {k === 'all' ? 'All' : FACT_KINDS.find(([v]) => v === k)?.[1]} <span className="text-faint tabular-nums">{n}</span>
                </button>
              )
            })}
          </div>
        )}
        {p.facts.length ? (
          // A long list scrolls inside the card: Add a fact and the tabs
          // stay in view. relative: screen-reader text is clipped with it
          <ul className="relative -mx-1 flex max-h-[min(560px,65vh)] flex-col gap-2 overflow-y-auto overscroll-contain px-1 py-0.5">
            {p.facts.map((fact, i) => ({ fact, i })).filter(({ fact }) => factKind === 'all' || fact.kind === factKind || !p.facts.some((f) => f.kind === factKind)).map(({ fact, i }) => (
              <li key={fact.id ?? `new-${i}`} className={cn('flex items-start gap-3 rounded-[10px] border border-l-[3px] bg-card px-4 py-3', FACT_TONE[fact.kind].edge)}>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {/* The kind leads; the row's number is no use to me */}
                  <span className={cn('text-[11.5px] font-semibold tracking-[.04em] uppercase', FACT_TONE[fact.kind].text)}>
                    {FACT_KINDS.find(([k]) => k === fact.kind)?.[1]}
                  </span>
                  <span className="text-sm">{fact.text}</span>
                  {fact.about && <span className="text-[13px] text-muted-foreground">{fact.about}</span>}
                  {fact.skills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {fact.skills.map((s) => (
                        <span key={s} className={CHIP}>
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <IconTip label="Edit fact"><button type="button" className={cn(ICON_BTN, '-my-1 shrink-0')} onClick={() => setDialog({ type: 'fact', index: i })} aria-label={`Edit the ${fact.kind} fact: ${fact.text.slice(0, 40)}`}>
                  <Pencil className="size-4" aria-hidden />
                </button></IconTip>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={ListChecks} title="No facts yet">
            Add the roles, projects and results you want assessments to use, or read them from your CV above.
          </EmptyState>
        )}
      </section>
      </fieldset>

      {dialog?.type === 'role' && (
        <RoleDialog
          role={dialog.index === null ? null : p.roles[dialog.index]}
          currency={p.currency}
          onClose={close}
          onSave={(role) => {
            set({ roles: dialog.index === null ? [...p.roles, role] : p.roles.map((r, i) => (i === dialog.index ? role : r)) })
            close()
          }}
          onRemove={() => {
            set({ roles: p.roles.filter((_, i) => i !== dialog.index) })
            close()
          }}
        />
      )}
      {dialog?.type === 'country' && (
        <CountryDialog
          taken={p.countries}
          onClose={close}
          onSave={(c) => {
            set({ countries: [...p.countries, c] })
            close()
          }}
        />
      )}
      {(dialog?.type === 'skill' || dialog?.type === 'skillEdit') && (
        <SkillDialog
          skill={dialog.type === 'skillEdit' ? p.skills.find((s) => s.name === dialog.name) ?? null : null}
          skills={p.skills.map((s) => s.name)}
          dictionary={dictionary.data ?? []}
          normalize={normalize}
          onClose={close}
          onSave={(name, level) => {
            // An edited skill stays where it is, so an unchanged one isn't an edit
            set({
              skills:
                dialog.type === 'skillEdit'
                  ? p.skills.map((s) => (s.name === dialog.name ? { name, level } : s))
                  : [...p.skills, { name, level }],
            })
            close()
          }}
          onRemove={() => {
            if (dialog.type === 'skillEdit') set({ skills: p.skills.filter((s) => s.name !== dialog.name) })
            close()
          }}
        />
      )}
      {dialog?.type === 'fact' && (
        <FactDialog
          fact={dialog.index === null ? null : p.facts[dialog.index]}
          initialKind={dialog.kind}
          normalize={normalize}
          onClose={close}
          onSave={(fact) => {
            set({ facts: dialog.index === null ? [...p.facts, fact] : p.facts.map((f, i) => (i === dialog.index ? fact : f)) })
            // Show the saved fact: on another kind's tab it would seem lost
            if (factKind !== 'all' && factKind !== fact.kind) setFactKind(fact.kind)
            close()
          }}
          onRemove={() => {
            set({ facts: p.facts.filter((_, i) => i !== dialog.index) })
            close()
          }}
        />
      )}
      {leaving.state === 'blocked' && (
        <Modal
          title="Leave without saving?"
          onClose={() => leaving.reset()}
          actions={
            <>
              <Button variant="outline" onClick={() => leaving.proceed()}>
                Leave
              </Button>
              <Button onClick={() => leaving.reset()}>Stay</Button>
            </>
          }
        >
          <p className="text-muted-foreground">Your profile has unsaved changes. They are lost if you leave this page now.</p>
        </Modal>
      )}
    </Page>
  )
}

function Page(props: React.ComponentProps<'div'>) {
  // The prototype's body text: 14px, line height 1.5
  return <div {...props} className="flex flex-col gap-[18px] text-sm leading-normal" />
}

const FIELD = 'flex flex-col gap-1.5 text-[13px] text-muted-foreground'

// A dialog's validation message. Its line is there before any error, so
// pressing Save on a wrong form doesn't make the dialog taller (and, as it is
// centred, move every field up)
function FormError({ children }: { children: string }) {
  return (
    <p role="alert" className="min-h-[1lh] text-[13px] text-bad">
      {children}
    </p>
  )
}

function Actions({ onClose, saveLabel, onSave, remove }: { onClose: () => void; saveLabel: string; onSave: () => void; remove?: { label: string; onClick: () => void } }) {
  return (
    <>
      {remove && (
        <button type="button" className={cn(BTN, BTN_PLAIN, 'mr-auto text-bad')} onClick={remove.onClick}>
          {remove.label}
        </button>
      )}
      <Button variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button onClick={onSave}>{saveLabel}</Button>
    </>
  )
}

// A yearly amount as typed: "75000", "75 000", "€75,000", "75k" or
// "1.2m" (the page shows amounts as 75k). null for empty, undefined for anything else
const amount = (text: string): number | null | undefined => {
  const plain = text.replace(/[\s,€$]/g, '').toLowerCase()
  if (!plain) return null
  const match = /^(\d+(?:\.\d+)?)([km]?)$/.exec(plain)
  if (!match) return undefined
  return Math.round(Number(match[1]) * ({ k: 1000, m: 1_000_000 }[match[2]] ?? 1))
}

// A saved amount in the field: €70k as the table shows it (and the
// prototype), when that is exact; otherwise the plain number, so saving
// the dialog unchanged never rounds it
const asTyped = (n: number | null, currency: Profile['currency']) => {
  if (n === null) return ''
  return n % 100 === 0 && n < 1_000_000 ? money(n, currency) : String(n)
}

function RoleDialog({ role, currency, onClose, onSave, onRemove }: { role: TargetRole | null; currency: Profile['currency']; onClose: () => void; onSave: (role: TargetRole) => void; onRemove: () => void }) {
  const [title, setTitle] = useState(role?.title ?? '')
  const [level, setLevel] = useState(role?.level ?? 'Senior')
  const [min, setMin] = useState(asTyped(role?.minSalary ?? null, currency))
  const [target, setTarget] = useState(asTyped(role?.targetSalary ?? null, currency))
  const [note, setNote] = useState(role?.note ?? '')
  const [error, setError] = useState('')
  const sign = currency === 'USD' ? '$' : '€'
  return (
    <Modal
      title={role ? 'Edit role' : 'Add a role'}
      onClose={onClose}
      actions={
        <Actions
          onClose={onClose}
          saveLabel={role ? 'Save role' : 'Add role'}
          remove={role ? { label: 'Remove role', onClick: onRemove } : undefined}
          onSave={() => {
            if (!title.trim()) return setError('Give the role a title.')
            const minSalary = amount(min)
            const targetSalary = amount(target)
            if (minSalary === undefined || targetSalary === undefined) {
              return setError('Write an amount as 75000 or 75k.')
            }
            if (minSalary !== null && targetSalary !== null && minSalary > targetSalary) {
              return setError('The minimum is above the target.')
            }
            // The id stays, so an unchanged role doesn't count as an edit
            onSave({ ...(role?.id ? { id: role.id } : {}), title: title.trim(), level, minSalary, targetSalary, note: note.trim() || null })
          }}
        />
      }
    >
      <label className={FIELD}>
        Role title
        <input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Solutions Engineer" autoFocus />
      </label>
      <label className={FIELD}>
        Level I’m aiming for
        <select className={SELECT} value={level} onChange={(e) => setLevel(e.target.value)}>
          {ROLE_LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-3">
        <label className={cn(FIELD, 'flex-[1_1_140px]')}>
          Minimum, a year
          <input className={INPUT} value={min} onChange={(e) => setMin(e.target.value)} placeholder={`${sign}60k`} />
        </label>
        <label className={cn(FIELD, 'flex-[1_1_140px]')}>
          Target, a year
          <input className={INPUT} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={`${sign}75k`} />
        </label>
      </div>
      <label className={FIELD}>
        Note to myself, optional
        <input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. career switch: ready to start lower" />
      </label>
      <p className="text-[12.5px] text-faint">
        The title is matched to postings by meaning, so “Forward Deployed Engineer” also catches “Solutions Engineer” or “Customer Engineer”. Salary can stay empty.
      </p>
      <FormError>{error}</FormError>
    </Modal>
  )
}

function CountryDialog({ taken, onClose, onSave }: { taken: string[]; onClose: () => void; onSave: (country: string) => void }) {
  const left = COUNTRIES.filter((c) => !taken.includes(c))
  const [country, setCountry] = useState(left[0] ?? '')
  return (
    <Modal
      title="Add a country"
      onClose={onClose}
      actions={
        left.length ? (
          <Actions onClose={onClose} saveLabel="Add country" onSave={() => country && onSave(country)} />
        ) : (
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {!left.length && <p className="text-muted-foreground">Every country on the list is already added.</p>}
      <label className={cn(FIELD, !left.length && 'hidden')}>
        Country I can work from
        <select className={SELECT} value={country} onChange={(e) => setCountry(e.target.value)} autoFocus>
          {left.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <p className="text-[12.5px] text-faint">
        Add a country only if you can legally work from it. Hybrid and office jobs are matched to these countries; remote jobs must allow at least one of them.
      </p>
    </Modal>
  )
}

function SkillDialog({ skill, skills, dictionary, normalize, onClose, onSave, onRemove }: { skill: { name: string; level: SkillLevel } | null; skills: string[]; dictionary: SkillEntry[]; normalize: (s: string) => string; onClose: () => void; onSave: (name: string, level: SkillLevel) => void; onRemove: () => void }) {
  const [name, setName] = useState(skill?.name ?? '')
  const [level, setLevel] = useState<SkillLevel>(skill?.level ?? 'some')
  const [error, setError] = useState('')
  return (
    <Modal
      title={skill ? `Edit ${skill.name}` : 'Add a skill'}
      onClose={onClose}
      actions={
        <Actions
          onClose={onClose}
          saveLabel={skill ? 'Save' : 'Add skill'}
          remove={skill ? { label: 'Remove skill', onClick: onRemove } : undefined}
          onSave={() => {
            if (skill) return onSave(skill.name, level)
            const canonical = normalize(name)
            if (!canonical) return setError('Type the skill’s name.')
            if (skills.some((s) => skillKey(s) === skillKey(canonical))) return setError(`${canonical} is already in your skills.`)
            onSave(canonical, level)
          }}
        />
      }
    >
      {!skill && (
        <label className={FIELD}>
          Skill
          <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} list="skill-dictionary" placeholder="e.g. PostgreSQL" autoFocus />
          <datalist id="skill-dictionary">
            {dictionary.map((d) => (
              <option key={d.name} value={d.name} />
            ))}
          </datalist>
          {/* Its line is kept while empty, so the dialog doesn't grow as you type */}
          <span className="min-h-[1lh] text-[12.5px] text-faint">
            {name.trim() && normalize(name) !== name.trim() && `Saved as ${normalize(name)}`}
          </span>
        </label>
      )}
      <label className={FIELD}>
        Level
        <select className={SELECT} value={level} onChange={(e) => setLevel(e.target.value as SkillLevel)} autoFocus={!!skill}>
          {LEVELS.map(([value, label, hint]) => (
            <option key={value} value={value}>
              {label}: {hint}
            </option>
          ))}
        </select>
      </label>
      <p className="text-[12.5px] text-faint">
        {skill
          ? 'The level changes the fit score: a required skill at “learning” counts as a gap, at “some” as a partial match.'
          : 'Use the usual name of the technology. Synonyms are handled for you (Postgres = PostgreSQL).'}
      </p>
      <FormError>{error}</FormError>
    </Modal>
  )
}

function FactDialog({ fact, initialKind, normalize, onClose, onSave, onRemove }: { fact: Fact | null; initialKind?: FactKind; normalize: (s: string) => string; onClose: () => void; onSave: (fact: Fact) => void; onRemove: () => void }) {
  const [kind, setKind] = useState<FactKind>(fact?.kind ?? initialKind ?? 'achievement')
  const [text, setText] = useState(fact?.text ?? '')
  const [about, setAbout] = useState(fact?.about ?? '')
  const [skills, setSkills] = useState(fact?.skills.join(', ') ?? '')
  const [error, setError] = useState('')
  return (
    <Modal
      title={fact ? 'Edit fact' : 'Add a fact'}
      onClose={onClose}
      actions={
        <Actions
          onClose={onClose}
          saveLabel={fact ? 'Save fact' : 'Add fact'}
          remove={fact ? { label: 'Delete fact', onClick: onRemove } : undefined}
          onSave={() => {
            if (text.trim().length < 10) return setError('Write the fact in at least a few words.')
            const list = [...new Set(skills.split(',').map(normalize).filter(Boolean))]
            onSave({
              ...(fact?.id ? { id: fact.id } : {}),
              kind,
              text: text.trim(),
              about: kind === 'role' ? about.trim() : '',
              skills: list,
            })
          }}
        />
      }
    >
      <label className={FIELD}>
        Kind
        <select className={SELECT} value={kind} onChange={(e) => setKind(e.target.value as FactKind)} autoFocus>
          {FACT_KINDS.map(([value, label, hint]) => (
            <option key={value} value={value}>
              {label}: {hint}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        The fact, in one or two sentences
        <textarea className={cn(INPUT, 'min-h-[70px] resize-y')} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === 'role' ? 'Title, company, dates: Frontend Team Lead, Revuze Project via AllstarsIT, March 2025–Present' : 'What you did and the result, ideally with a number'} />
      </label>
      {/* A role's project is the same on every resume: printed as written */}
      {kind === 'role' && (
        <label className={FIELD}>
          About the project, optional
          <textarea className={cn(INPUT, 'min-h-[60px] resize-y')} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} placeholder="Revuze is an AI-powered consumer intelligence platform…" />
          <span className="text-[12.5px] font-normal text-faint">Printed under the company on every resume, exactly as written. Two roles at one company share the newest one’s.</span>
        </label>
      )}
      <label className={FIELD}>
        Skills it proves, comma-separated
        <input className={INPUT} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="TypeScript, Leadership" />
      </label>
      <p className="text-[12.5px] text-faint">A fact you write yourself is used as it is. Save the profile to apply.</p>
      <FormError>{error}</FormError>
    </Modal>
  )
}

// Skills that look doubled, or a language listed as a skill: a quiet note
// under the list, for me to fix by hand
function SkillHints({ skills }: { skills: Skill[] }) {
  const { duplicates, languages } = skillHints(skills)
  if (!duplicates.length && !languages.length) return null
  return (
    <div className="flex flex-col gap-1 rounded-[10px] bg-warn-bg px-3.5 py-2.5 text-[13px]">
      {duplicates.length > 0 && (
        <p>
          <b className="font-semibold text-warn">Possibly the same skill twice:</b>{' '}
          {duplicates.map(([a, b]) => `${a} and ${b}`).join('; ')}. Keeping one makes the fit count clearer.
        </p>
      )}
      {languages.length > 0 && (
        <p>
          <b className="font-semibold text-warn">A language among the skills:</b> {languages.join(', ')}. Add it as a
          Language fact instead: resumes list languages from there.
        </p>
      )}
    </div>
  )
}
