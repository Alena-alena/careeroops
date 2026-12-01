import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Loader2, Pencil, Printer, UserRound, X } from 'lucide-react'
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
  saveResumeEdit,
  tailorResume,
  type GroundedLine,
  type Resume,
  type ResumeContent,
  type ResumeVersion,
} from '@/lib/resumes'
import { AI_CARD, BTN, BTN_PLAIN, CARD, ICON_BTN, INPUT, SELECT } from '@/lib/styles'
import { cn } from '@/lib/utils'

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
  const [picked, setPicked] = useState<number | null>(null)
  const sentId = job.application?.resumeId ?? null
  const shownId =
    [picked, sentId].find((id) => id !== null && versions.some((v) => v.id === id)) ?? versions[0]?.id ?? null
  const shown = versions.find((v) => v.id === shownId) ?? null
  const resume = useQuery({
    queryKey: resumeKey(shownId ?? 0),
    queryFn: () => fetchResume(shownId!),
    enabled: shownId !== null,
    // A version never changes
    staleTime: Infinity,
  })
  const contact = useQuery({ queryKey: contactKey, queryFn: fetchContact })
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
  const canWrite = Boolean(job.reading) && facts.length > 0
  const whyNot = !job.reading ? (
    <EmptyState ai icon={FileText} title="No resume yet">
      A resume is written to the AI’s reading of the posting, and this one isn’t read yet.
    </EmptyState>
  ) : (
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
          <div className="flex items-center gap-2">
            <VersionPicker versions={versions} value={shown.id} sentId={sentId} onChange={setPicked} />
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
                onClick={() => printResume(contact.data, job.company.name)}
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
                It may miss facts you added or cite ones you changed. A new version is one more model call.
              </span>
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
              <Sheet content={resume.data.content} contact={contact.data} byId={byId} />
              <PrintCopy content={resume.data.content} contact={contact.data} />
            </>
          )}
          {!editing && (list.data.running ? <Writing /> : canWrite && write('Write a new version', true))}
        </>
      )}
    </section>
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

function VersionPicker({
  versions,
  value,
  sentId,
  onChange,
}: {
  versions: ResumeVersion[]
  value: number
  sentId: number | null
  onChange: (id: number) => void
}) {
  // One version: nothing to pick, only to say what it is
  if (versions.length === 1) {
    return <span className="text-[12.5px] text-faint">{versionLabel(versions[0], sentId)}</span>
  }
  return (
    <select
      aria-label="Resume version"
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

// The resume as it will look on paper: my contact, then the content. Each
// line that says something about me shows its facts on hover and focus
function Sheet({ content, contact, byId }: { content: ResumeContent; contact?: Contact; byId: FactsById }) {
  return (
    <article className="flex flex-col gap-4 rounded-lg border bg-card px-6 py-5 text-[14px] leading-relaxed shadow-xs">
      <Head content={content} contact={contact} />
      <Section title="Summary">
        <Sourced line={content.summary} byId={byId} />
      </Section>
      {content.experience.length > 0 && (
        <Section title="Experience">
          {content.experience.map((role) => (
            <div key={role.roleFactId} className="flex flex-col gap-1">
              <Sourced
                line={{ text: '', factIds: [role.roleFactId] }}
                byId={byId}
                className="flex flex-wrap items-baseline justify-between gap-x-3"
              >
                <span>
                  <b className="font-semibold">{role.title}</b>
                  {role.company && <span className="text-muted-foreground"> · {role.company}</span>}
                </span>
                <span className="text-[13px] text-muted-foreground">{role.dates}</span>
              </Sourced>
              {role.bullets.length > 0 && (
                <ul className="flex list-disc flex-col gap-0.5 pl-5">
                  {role.bullets.map((b, i) => (
                    <li key={i}>
                      <Sourced line={b} byId={byId} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Section>
      )}
      {content.skills.length > 0 && (
        <Section title="Skills">
          <p>{content.skills.join(' · ')}</p>
        </Section>
      )}
      {content.other.length > 0 && (
        <Section title="Education and more">
          <ul className="flex flex-col gap-0.5">
            {content.other.map((o) => (
              <li key={o.factId}>
                <Sourced line={{ text: o.text, factIds: [o.factId] }} byId={byId} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </article>
  )
}

// On screen a link shows its name; on paper its address, since a printed
// "LinkedIn" leads nowhere
function Head({ content, contact, print }: { content: ResumeContent; contact?: Contact; print?: boolean }) {
  const reach = [contact?.email, contact?.phone, contact?.location].filter(Boolean)
  return (
    <header className="flex flex-col gap-0.5">
      {contact?.fullName && <h3 className="font-heading text-[22px] leading-tight">{contact.fullName}</h3>}
      {content.headline && <p className="font-semibold text-muted-foreground">{content.headline}</p>}
      {(reach.length > 0 || (contact?.links.length ?? 0) > 0) && (
        <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
          {reach.map((r) => (
            <span key={r}>{r}</span>
          ))}
          {contact?.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-primary">
              {print ? l.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '') : l.label}
            </a>
          ))}
        </p>
      )}
    </header>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="border-b pb-1 text-[12px] font-bold tracking-[.06em] text-muted-foreground uppercase">{title}</h4>
      {children}
    </section>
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

function Sources({ ids, byId }: { ids: number[]; byId: FactsById }) {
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
  const [skills, setSkills] = useState(resume.content.skills.join(', '))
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
  const content: ResumeContent = {
    ...draft,
    skills: [...new Set(skills.split(',').map((s) => s.trim()).filter(Boolean))],
  }
  const problem = !content.summary.text.trim()
    ? 'The summary is empty'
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
          maxLength={600}
          value={draft.summary.text}
          onChange={(e) => edit((d) => void (d.summary.text = e.target.value))}
        />
      </Field>
      {draft.experience.map((role, r) => (
        <fieldset key={role.roleFactId} className="flex flex-col gap-2">
          <legend className="mb-1.5 font-semibold">
            {role.title || 'Role'}
            {role.company && <span className="font-normal text-muted-foreground"> · {role.company}</span>}
            <span className="font-normal text-faint"> · {role.dates}</span>
          </legend>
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
      <Field label="Skills, comma separated">
        <input className={INPUT} value={skills} onChange={(e) => setSkills(e.target.value)} />
      </Field>
      {draft.other.length > 0 && (
        <Field label="Education and more">
          <ul className="flex flex-col gap-1">
            {draft.other.map((o, i) => (
              <li key={o.factId} className="flex items-center justify-between gap-2">
                <span>{o.text}</span>
                <IconTip label="Take this line out">
                  <button
                    type="button"
                    className={cn(ICON_BTN, 'hover:text-bad')}
                    aria-label={`Take ${o.text} out`}
                    onClick={() => edit((d) => void d.other.splice(i, 1))}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </IconTip>
              </li>
            ))}
          </ul>
        </Field>
      )}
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
function SourceNote({ ids, byId }: { ids: number[]; byId: FactsById }) {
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
      <Head content={content} contact={contact} print />
      <Section title="Summary">
        <p>{content.summary.text}</p>
      </Section>
      {content.experience.length > 0 && (
        <Section title="Experience">
          {content.experience.map((role) => (
            <div key={role.roleFactId} className="resume-role">
              <p className="flex justify-between gap-3">
                <span>
                  <b>{role.title}</b>
                  {role.company && ` · ${role.company}`}
                </span>
                <span>{role.dates}</span>
              </p>
              {role.bullets.length > 0 && (
                <ul className="list-disc pl-5">
                  {role.bullets.map((b, i) => (
                    <li key={i}>{b.text}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Section>
      )}
      {content.skills.length > 0 && (
        <Section title="Skills">
          <p>{content.skills.join(' · ')}</p>
        </Section>
      )}
      {content.other.length > 0 && (
        <Section title="Education and more">
          <ul>
            {content.other.map((o) => (
              <li key={o.factId}>{o.text}</li>
            ))}
          </ul>
        </Section>
      )}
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

