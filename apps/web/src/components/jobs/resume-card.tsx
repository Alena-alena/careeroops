import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, Loader2, Minus, Pencil, Printer, UserRound, X } from 'lucide-react'
import { EmptyState } from '@/components/empty-state'
import { Link } from 'react-router'
import { AiCallButton } from '@/components/jobs/ai-call-button'
import { aiCallError } from '@/lib/ai-errors'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { contactKey, fetchContact, type Contact } from '@/lib/contact'
import { formatDate } from '@/lib/format'
import type { JobDetail } from '@/lib/jobs'
import type { Fact } from '@/lib/profile'
import {
  estimateResume,
  fetchResume,
  fetchResumes,
  resumeKey,
  resumesKey,
  refreshResume,
  saveResumeEdit,
  setResumeContact,
  tailorResume,
  type GroundedLine,
  type Resume,
  type ResumeContent,
  type ResumeVersion,
  type SkillGroup,
} from '@/lib/resumes'
import { AI_CARD, BTN, BTN_PLAIN, CARD, ICON_BTN, INPUT, SELECT } from '@/lib/styles'
import { cn } from '@/lib/utils'
import { ResumeLayout } from '@/components/jobs/resume-sheet'

type FactsById = Map<number, Fact>

// A resume for this job (S2, decision 012): the model writes it from my
// profile facts only, every line pointing to the facts behind it (shown on
// hover). I can edit it; each save is a new version, so the one I sent
// stays as it was. My contact details head it here and in the PDF; they
// never go to the model.
export function ResumeCard({ job, facts }: { job: JobDetail; facts: Fact[] }) {
  const queryClient = useQueryClient()
  const list = useQuery({
    queryKey: resumesKey(job.id),
    queryFn: () => fetchResumes(job.id),
    // One being written (from another tab, or before a reload): look again
    // until it's there
    refetchInterval: (q) => (q.state.data?.running ? 3000 : false),
  })
  const versions = list.data?.versions ?? []
  // The version shown: the one I picked, else the one I sent with my
  // application, else the newest
  const [pickedVersion, setPicked] = useState<number | null>(null)
  const sentId = job.application?.resumeId ?? null
  const shownId =
    [pickedVersion, sentId].find((id) => id !== null && versions.some((v) => v.id === id)) ?? versions[0]?.id ?? null
  const shown = versions.find((v) => v.id === shownId) ?? null
  const resume = useQuery({
    queryKey: resumeKey(shownId ?? 0),
    queryFn: () => fetchResume(shownId!),
    enabled: shownId !== null,
    // A version never changes
    staleTime: Infinity,
  })
  const contact = useQuery({ queryKey: contactKey, queryFn: fetchContact })
  // The email and name this job's resumes show: the ones I picked for it
  // while they are still mine, else my defaults
  const emails = contact.data?.emails ?? []
  const names = contact.data?.fullNames ?? []
  const pickedEmail = list.data?.email ?? null
  const pickedName = list.data?.fullName ?? null
  const shownContact: Contact | undefined = contact.data && {
    ...contact.data,
    email: pickedEmail && emails.includes(pickedEmail) ? pickedEmail : contact.data.email,
    fullName: pickedName && names.includes(pickedName) ? pickedName : contact.data.fullName,
  }
  // Picking my default clears the pick, so the job follows my default later
  const pick = useMutation({
    mutationFn: (p: { email?: string; fullName?: string }) =>
      setResumeContact(job.id, {
        ...(p.email !== undefined ? { email: p.email === contact.data?.email ? null : p.email } : {}),
        ...(p.fullName !== undefined ? { fullName: p.fullName === contact.data?.fullName ? null : p.fullName } : {}),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resumesKey(job.id) }),
  })
  const [editing, setEditing] = useState(false)
  const byId: FactsById = new Map(facts.flatMap((f) => (f.id === undefined ? [] : [[f.id, f] as const])))

  const showNew = (r: Resume) => {
    queryClient.setQueryData(resumeKey(r.id), r)
    setPicked(r.id)
    return queryClient.invalidateQueries({ queryKey: resumesKey(job.id) })
  }

  const write = (label: string, quiet?: boolean) => (
    <AiCallButton
      id={['tailor', job.id]}
      label={label}
      run="Write"
      runningLabel="Writing…"
      quiet={quiet}
      estimate={() => estimateResume(job.id)}
      call={() => tailorResume(job.id)}
      onSuccess={showNew}
      errorText={resumeError}
    />
  )

  // Written from the AI's reading of the posting and my facts: without
  // them, no new version (the ones written stay shown)
  // A job the AI hasn't read is read in the same click, its price included
  const canWrite = facts.length > 0
  const whyNot = (
    <EmptyState
      ai
      icon={UserRound}
      title="No facts to write from yet"
      action={
        <Link to="/profile" className="text-primary">
          Add facts or read a CV
        </Link>
      }
    >
      A resume is written from your profile facts only, and there are none yet.
    </EmptyState>
  )
  return (
    <section className={cn(CARD, AI_CARD)} aria-labelledby="resume-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="resume-title" className="scroll-mt-20 text-[17px]">
            Resume for this job
          </h2>
          <InfoTip label="About resumes">
            Written by the AI from your profile facts only: every line points to the facts behind it, and code checks
            that no fact, number or skill is invented. Hover a line to see its sources. Each edit you save is a new
            version, so the one you sent stays as it was. Your contact details are added here and in the PDF; they are
            never sent to the model.
          </InfoTip>
        </div>
        {shown && !editing && (
          <div className="flex flex-wrap items-center gap-2">
            <VersionPicker versions={versions} value={shown.id} sentId={sentId} onChange={setPicked} />
            {names.length > 1 && shownContact && (
              <ContactPick
                label="Name on this resume"
                values={names}
                value={shownContact.fullName}
                fallback={contact.data?.fullName}
                disabled={pick.isPending}
                onChange={(fullName) => pick.mutate({ fullName })}
              />
            )}
            {emails.length > 1 && shownContact && (
              <ContactPick
                label="Email on this resume"
                values={emails}
                value={shownContact.email}
                fallback={contact.data?.email}
                disabled={pick.isPending}
                onChange={(email) => pick.mutate({ email })}
              />
            )}
            <IconTip label="Edit this version">
              <button type="button" className={ICON_BTN} onClick={() => setEditing(true)} aria-label="Edit the resume">
                <Pencil className="size-4" aria-hidden />
              </button>
            </IconTip>
            <IconTip label="Download as PDF (print, then Save as PDF)">
              <button
                type="button"
                className={ICON_BTN}
                disabled={!resume.data}
                onClick={() => printResume(shownContact, job.company.name)}
                aria-label="Download the resume as PDF"
              >
                <Printer className="size-4" aria-hidden />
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
          Could not load the resumes for this job.
        </p>
      ) : !shown ? (
        list.data.running ? (
          <Writing />
        ) : !canWrite ? (
          whyNot
        ) : (
          <EmptyState ai icon={FileText} title="No resume for this job yet" action={write('Write a resume')}>
            The AI picks and rewords your profile facts for what this posting asks, and invents nothing. Every line
            shows the facts it comes from.
          </EmptyState>
        )
      ) : (
        <>
          {shown.stale && !editing && (
            <div className="flex flex-col gap-1 rounded-[10px] bg-warn-bg px-4 py-3">
              <b className="font-semibold text-warn">Your profile changed after this version</b>
              <span className="text-[13px] text-muted-foreground">
                Update it from your profile for free: each role’s title, company and dates, the project descriptions
                and your education are taken again from your facts, and the lines keep their words. For lines written
                from new facts, write a new version (one model call).
              </span>
              <RefreshButton jobId={job.id} basedOnId={shown.id} onDone={showNew} />
            </div>
          )}
          {!contact.data?.fullName && contact.isSuccess && (
            <p className="text-[13px] text-muted-foreground">
              No name or contact details on it yet:{' '}
              <Link to="/profile#contact" className="text-primary">
                add them in your profile
              </Link>
              .
            </p>
          )}
          {resume.isError ? (
            <p role="alert" className="text-bad">
              Could not load this version.
            </p>
          ) : !resume.data ? (
            <div className="h-64 animate-pulse rounded-lg bg-muted" />
          ) : editing ? (
            <Editor
              key={resume.data.id}
              jobId={job.id}
              resume={resume.data}
              byId={byId}
              onDone={(saved) => {
                setEditing(false)
                if (saved) void showNew(saved)
              }}
            />
          ) : (
            <>
              <Coverage content={resume.data.content} byId={byId} />
              <Sheet content={resume.data.content} contact={shownContact} byId={byId} />
              <PrintCopy content={resume.data.content} contact={shownContact} />
            </>
          )}
          {!editing && (list.data.running ? <Writing /> : canWrite && write('Write a new version', true))}
        </>
      )}
    </section>
  )
}

// What the job asks and whether the resume shows it: by a fact a line of
// this version still cites (an edit may have taken it out), else not. The
// ones no fact shows are for the profile, or the cover letter, to answer
function Coverage({ content, byId }: { content: ResumeContent; byId: FactsById }) {
  const asked = content.coverage
  if (!asked?.length) return null
  // A role's own section shows it too ("Frontend Team Lead")
  const cited = new Set([
    ...content.summary.factIds,
    ...content.experience.flatMap((r) => [r.roleFactId, ...r.bullets.flatMap((b) => b.factIds)]),
  ])
  const rows = asked.map((c) => ({ ...c, shown: c.factIds.filter((id) => cited.has(id)) }))
  const covered = rows.filter((r) => r.shown.length).length
  const missing = rows.filter((r) => !r.shown.length).map((r) => r.requirement)
  return (
    <details className="rounded-[10px] bg-muted px-4 py-2.5 text-[13.5px]">
      <summary className="cursor-pointer">
        <b className="font-semibold">
          Shows {covered} of {rows.length} things this job asks for
        </b>
        {missing.length > 0 && (
          <span className="text-muted-foreground">
            {' '}
            · not shown: {missing.slice(0, 3).join(', ')}
            {missing.length > 3 && ` and ${missing.length - 3} more`}
          </span>
        )}
      </summary>
      <ul className="mt-2 flex flex-col gap-1">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-2">
            {r.shown.length ? (
              <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Shown" />
            ) : (
              <Minus className="mt-0.5 size-4 shrink-0 text-faint" aria-label="Not shown" />
            )}
            <span>
              {r.requirement}
              {r.shown.length > 0 && (
                <span className="text-faint"> · {r.shown.map((id) => byId.get(id)?.text ?? `fact ${id}`).join('; ').slice(0, 140)}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <p className="mt-2 text-[12.5px] text-muted-foreground">
          No fact in your profile shows the ones not shown. Where one is true, add it as a fact and write a new version;
          otherwise the cover letter can speak to it.
        </p>
      )}
    </details>
  )
}

// One of my names or emails for this job's resume, my default marked
function ContactPick({
  label,
  values,
  value,
  fallback,
  disabled,
  onChange,
}: {
  label: string
  values: string[]
  value: string
  fallback?: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <select
      aria-label={label}
      className={cn(SELECT, 'max-w-[220px] py-1 text-[13px]')}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {values.map((v) => (
        <option key={v} value={v}>
          {v}
          {v === fallback ? ' (default)' : ''}
        </option>
      ))}
    </select>
  )
}

// A new version from my profile as it is now, with no model call
function RefreshButton({
  jobId,
  basedOnId,
  onDone,
}: {
  jobId: number
  basedOnId: number
  onDone: (r: Resume) => unknown
}) {
  const refresh = useMutation({
    mutationFn: () => refreshResume(jobId, basedOnId),
    onSuccess: ({ resume }) => onDone(resume),
  })
  return (
    <div className="mt-1 flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={cn(BTN, BTN_PLAIN, 'self-start')}
        disabled={refresh.isPending}
        onClick={() => refresh.mutate()}
      >
        {refresh.isPending ? 'Updating…' : 'Update from profile'}
      </button>
      {refresh.isError && (
        <span role="alert" className="text-sm text-bad">
          {refresh.error instanceof ApiError ? refresh.error.message : 'Could not reach the API.'}
        </span>
      )}
    </div>
  )
}

function Writing() {
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Writing a resume from your profile… usually 10–30 seconds.
      You can leave this page; it is saved.
    </p>
  )
}

// Shared with the cover letter card: its versions are numbered the same way
export function VersionPicker({
  versions,
  value,
  sentId,
  onChange,
  label = 'Resume version',
}: {
  versions: ResumeVersion[]
  value: number
  sentId: number | null
  onChange: (id: number) => void
  label?: string
}) {
  // One version: nothing to pick, only to say what it is
  if (versions.length === 1) {
    return <span className="text-[12.5px] text-faint">{versionLabel(versions[0], sentId)}</span>
  }
  return (
    <select
      aria-label={label}
      className={cn(SELECT, 'py-1 text-[13px]')}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {versions.map((v) => (
        <option key={v.id} value={v.id}>
          {versionLabel(v, sentId)}
        </option>
      ))}
    </select>
  )
}

// "· sent": the version that went with my application
const versionLabel = (v: ResumeVersion, sentId: number | null) =>
  `v${v.version} · ${v.source === 'ai' ? 'by AI' : 'your edit'} · ${formatDate(v.createdAt)}${v.stale ? ' · outdated' : ''}${v.id === sentId ? ' · sent' : ''}`

// The resume as it will look on paper (the layout of my own CV). Each line
// that says something about me shows its facts on hover and focus
function Sheet({ content, contact, byId }: { content: ResumeContent; contact?: Contact; byId: FactsById }) {
  return (
    <article className="rounded-lg border bg-card px-6 py-5 shadow-xs">
      <ResumeLayout
        content={content}
        contact={contact}
        line={(line, text) => (
          <Sourced line={line} byId={byId}>
            {text}
          </Sourced>
        )}
        role={(r, header) => (
          <Sourced line={{ text: '', factIds: [r.roleFactId] }} byId={byId} className="block">
            {header}
          </Sourced>
        )}
      />
    </article>
  )
}

// A line with its sources: hovered or focused, it lights up and lists the
// profile facts it rests on
function Sourced({
  line,
  byId,
  className,
  children,
}: {
  line: GroundedLine
  byId: FactsById
  className?: string
  children?: React.ReactNode
}) {
  const body = children ?? line.text
  if (!line.factIds.length) return <span className={className}>{body}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            '-mx-1 rounded-[5px] px-1 outline-none hover:bg-ai-bg focus-visible:bg-ai-bg focus-visible:ring-2 focus-visible:ring-ai-line',
            className ?? 'inline',
          )}
        >
          {body}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" align="start" className="max-w-[360px]">
        <Sources ids={line.factIds} byId={byId} />
      </TooltipContent>
    </Tooltip>
  )
}

export function Sources({ ids, byId }: { ids: number[]; byId: FactsById }) {
  return (
    <div className="flex flex-col gap-1 text-left">
      <span className="text-[11px] font-semibold tracking-[.04em] uppercase opacity-70">
        From your profile
      </span>
      <ul className="flex flex-col gap-0.5">
        {ids.map((id) => {
          const fact = byId.get(id)
          return <li key={id}>{fact ? fact.text : <i className="opacity-70">a fact since removed from your profile</i>}</li>
        })}
      </ul>
    </div>
  )
}

// My edit of a version: the words are mine, the sources stay. Lines can be
// reworded or taken out; nothing new can cite a fact it doesn't come from.
// Saved as the next version.
function Editor({
  jobId,
  resume,
  byId,
  onDone,
}: {
  jobId: number
  resume: Resume
  byId: FactsById
  onDone: (saved: Resume | null) => void
}) {
  const [draft, setDraft] = useState<ResumeContent>(() => structuredClone(resume.content))
  // Grouped as "Frontend: TypeScript, Angular", one group a line; a resume
  // made before groups keeps its one comma-separated list
  const grouped = Boolean(resume.content.skillGroups?.length)
  const [skills, setSkills] = useState(
    grouped
      ? resume.content.skillGroups!.map((g) => `${g.name}: ${g.skills.join(', ')}`).join('\n')
      : resume.content.skills.join(', '),
  )
  const save = useMutation({
    mutationFn: (content: ResumeContent) => saveResumeEdit(jobId, resume.id, content),
    onSuccess: (saved) => onDone(saved),
  })
  const edit = (change: (d: ResumeContent) => void) =>
    setDraft((d) => {
      const next = structuredClone(d)
      change(next)
      return next
    })
  const groups = grouped ? skillLines(skills) : undefined
  const content: ResumeContent = {
    ...draft,
    ...(groups ? { skillGroups: groups } : {}),
    skills: groups ? groups.flatMap((g) => g.skills) : list(skills),
  }
  const problem = !content.summary.text.trim()
    ? 'The summary is empty'
    : groups?.some((g) => !g.name || g.name.length > 40)
      ? 'Each skills line needs a short group name before the colon'
      : content.experience.some((r) => r.bullets.some((b) => !b.text.trim()))
        ? 'A bullet is empty: write it or take it out'
        : null
  const unchanged = JSON.stringify(content) === JSON.stringify(resume.content)

  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card px-5 py-4 text-[14px]">
      <Field label="Headline">
        <input
          className={INPUT}
          maxLength={160}
          value={draft.headline}
          onChange={(e) => edit((d) => void (d.headline = e.target.value))}
        />
      </Field>
      <Field label="Summary" sources={<SourceNote ids={draft.summary.factIds} byId={byId} />}>
        <textarea
          className={cn(INPUT, 'min-h-[84px] resize-y')}
          maxLength={1000}
          value={draft.summary.text}
          onChange={(e) => edit((d) => void (d.summary.text = e.target.value))}
        />
      </Field>
      {grouped ? (
        <Field label="Technical skills, one group a line: “Frontend: TypeScript, Angular”">
          <textarea
            className={cn(INPUT, 'min-h-[120px] resize-y')}
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
          />
        </Field>
      ) : (
        <Field label="Skills, comma separated">
          <input className={INPUT} value={skills} onChange={(e) => setSkills(e.target.value)} />
        </Field>
      )}
      <p className="text-[12.5px] text-faint">
        **Words between double asterisks** print in bold. The header, each project’s description and your education
        are the same on every resume: change them in Profile.
      </p>
      {draft.experience.map((role, r) => (
        <fieldset key={role.roleFactId} className="flex flex-col gap-2">
          <legend className="mb-1.5 font-semibold">{role.title || 'Role'}</legend>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_180px]">
            {(
              [
                ['title', 'Title', 160],
                ['company', 'Company', 160],
                ['dates', 'Dates', 80],
              ] as const
            ).map(([field, label, max]) => (
              <input
                key={field}
                aria-label={`${label} of ${role.title || 'this role'}`}
                placeholder={label}
                className={cn(INPUT, 'py-1.5 text-[13.5px]')}
                maxLength={max}
                value={role[field]}
                onChange={(e) => edit((d) => void (d.experience[r][field] = e.target.value))}
              />
            ))}
          </div>
          {role.bullets.map((b, i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <textarea
                  aria-label={`Bullet ${i + 1} under ${role.title || 'this role'}`}
                  className={cn(INPUT, 'min-h-[60px] resize-y')}
                  maxLength={600}
                  value={b.text}
                  onChange={(e) => edit((d) => void (d.experience[r].bullets[i].text = e.target.value))}
                />
                <SourceNote ids={b.factIds} byId={byId} />
              </div>
              <IconTip label="Take this bullet out">
                <button
                  type="button"
                  className={cn(ICON_BTN, 'hover:text-bad')}
                  aria-label={`Take bullet ${i + 1} out`}
                  onClick={() => edit((d) => void d.experience[r].bullets.splice(i, 1))}
                >
                  <X className="size-4" aria-hidden />
                </button>
              </IconTip>
            </div>
          ))}
          {role.bullets.length === 0 && <p className="text-[13px] text-faint">No bullets: the role is listed alone.</p>}
        </fieldset>
      ))}
      {(problem || save.isError) && (
        <p role="alert" className="text-sm text-bad">
          {problem ?? (save.error instanceof ApiError ? save.error.message : 'Could not reach the API.')} Nothing was
          saved.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(BTN, 'border-primary bg-primary text-primary-foreground')}
          disabled={Boolean(problem) || unchanged || save.isPending}
          onClick={() => save.mutate(content)}
        >
          {save.isPending ? 'Saving…' : 'Save as a new version'}
        </button>
        <button type="button" className={cn(BTN, BTN_PLAIN)} disabled={save.isPending} onClick={() => onDone(null)}>
          Cancel
        </button>
        <span className="text-[12.5px] text-faint">v{resume.version} stays as it is.</span>
      </div>
    </div>
  )
}

function Field({ label, sources, children }: { label: string; sources?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
      {label}
      {children}
      {sources}
    </label>
  )
}

// Under an edited line: the facts it stays tied to
export function SourceNote({ ids, byId }: { ids: number[]; byId: FactsById }) {
  if (!ids.length) return null
  return (
    <span className="line-clamp-2 text-[12px] text-faint">
      From: {ids.map((id) => byId.get(id)?.text ?? 'a fact since removed').join(' · ')}
    </span>
  )
}

// The copy the browser prints: outside the app's layout, so the page
// prints only the resume. Hidden on screen (index.css, #resume-print)
function PrintCopy({ content, contact }: { content: ResumeContent; contact?: Contact }) {
  return createPortal(
    <div id="resume-print">
      <ResumeLayout content={content} contact={contact} />
    </div>,
    document.body,
  )
}

// The browser's print dialog saves the PDF; the page's title names the file
function printResume(contact: Contact | undefined, company: string) {
  const title = document.title
  document.title = [contact?.fullName || 'Resume', company].join(' – ')
  // Only this print shows the resume alone; Cmd+P prints the page as it is
  document.body.classList.add('printing-resume')
  window.addEventListener(
    'afterprint',
    () => {
      document.title = title
      document.body.classList.remove('printing-resume')
    },
    { once: true },
  )
  window.print()
}

function resumeError(err: unknown): string {
  if (err instanceof ApiError && err.code === 'resume_running') {
    return 'A resume for this job is being written already: it appears here when it’s done.'
  }
  return aiCallError(err, 'Writing the resume')
}


const list = (text: string) => [...new Set(text.split(',').map((s) => s.trim()).filter(Boolean))]

// "Frontend: TypeScript, Angular" lines as groups; a line with no skills
// after its colon is left out
function skillLines(text: string): SkillGroup[] {
  return text
    .split('\n')
    .map((line) => {
      const at = line.indexOf(':')
      return { name: line.slice(0, Math.max(at, 0)).trim(), skills: list(line.slice(at + 1)) }
    })
    .filter((g) => g.skills.length)
}
