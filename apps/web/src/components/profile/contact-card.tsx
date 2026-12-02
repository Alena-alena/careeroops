import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Plus, Trash2 } from 'lucide-react'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { contactKey, contactProblem, fetchContact, saveContact, type Contact } from '@/lib/contact'
import { CARD, ICON_BTN, INPUT } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The contact as one string, fields in a fixed order: Postgres gives a
// link's keys back in its own order (url before label), so comparing the
// raw JSON would call a saved contact changed and save it again forever
const key = (c: Contact) =>
  // Names trimmed as the API stores them: a space being typed is no change
  JSON.stringify([
    c.fullName.trim(),
    c.fullNames.map((n) => n.trim()),
    c.email,
    c.emails,
    c.phone,
    c.location,
    c.links.map((l) => [l.label, l.url]),
  ])

// As the profile: saved on its own a moment after the last change
const AUTOSAVE_MS = 800

const FIELD = 'flex flex-col gap-1.5 text-[13px] text-muted-foreground'

// The head of every resume (S2): name, how to reach me, my links. Kept apart
// from the profile: it is not a new profile version, and never goes to the AI
// About me, in one card: my contact for resumes (saved as I type, never
// sent to the AI) and, beside it, `work`: where and how I work, which the
// profile page saves with the profile
export function ContactCard({ work }: { work?: React.ReactNode }) {
  const queryClient = useQueryClient()
  const contact = useQuery({ queryKey: contactKey, queryFn: fetchContact })
  const [draft, setDraft] = useState<Contact | null>(null)
  // The draft a save failed on: not sent again by itself, or a failing API
  // would be called in a loop; the next change sends it
  const [failedOn, setFailedOn] = useState<string | null>(null)
  if (contact.data && !draft) setDraft(contact.data)

  const save = useMutation({
    mutationFn: saveContact,
    onSuccess: (saved) => {
      queryClient.setQueryData(contactKey, saved)
      setDraft((d) => (d ? { ...d, updatedAt: saved.updatedAt } : d))
      setFailedOn(null)
    },
    onError: (_err, sent) => setFailedOn(key(sent)),
  })

  const json = draft ? key(draft) : null
  const savedJson = contact.data ? key(contact.data) : null
  const dirty = json !== savedJson
  const problem = draft ? contactProblem(draft) : null
  const { mutate: send, isPending: sending } = save
  useEffect(() => {
    if (!draft || !dirty || problem || sending || json === failedOn) return
    const timer = setTimeout(() => send(draft), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [draft, json, dirty, problem, sending, failedOn, send])

  if (!draft) return null
  // The email for resumes is always one of the list: the first when the
  // one it was is changed away or removed
  const set = (patch: Partial<Contact>) => {
    const next = { ...draft, ...patch }
    if (!next.emails.includes(next.email)) next.email = next.emails[0] ?? ''
    if (!next.fullNames.includes(next.fullName)) next.fullName = next.fullNames[0] ?? ''
    setDraft(next)
  }
  const setLink = (i: number, patch: Partial<Contact['links'][number]>) =>
    set({ links: draft.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) })

  return (
    <section id="contact" className={cn(CARD, 'scroll-mt-4')} aria-labelledby="about-title">
      <h2 id="about-title" className="text-[17px]">
        About me
      </h2>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold">Contact for resumes</h3>
            <InfoTip label="About contact details">
              The head of every resume made for a job. Kept on this page only: it is never sent to the AI, and changing
              it doesn’t make your job assessments outdated.
            </InfoTip>
          </div>
        </div>
        <span role="status" className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
          {sending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden /> Saving…
            </>
          ) : problem && dirty ? (
            <span className="text-warn">{problem}</span>
          ) : dirty ? (
            'Saving soon…'
          ) : draft.updatedAt ? (
            <>
              <Check className="size-4 text-ok" aria-hidden /> Saved
            </>
          ) : null}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={FIELD}>
          Location
          <input className={INPUT} value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder="Kraków, Poland" autoComplete="address-level2" />
        </label>
        <label className={FIELD}>
          Phone
          <input className={INPUT} type="tel" value={draft.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+48 …" autoComplete="tel" />
        </label>
      </div>

      <Choices
        label="Names"
        tip="The marked one heads your resumes. On a job’s resume you can pick another of these for that job."
        noun="name"
        values={draft.fullNames}
        chosen={draft.fullName}
        placeholder="Olena Perepechyon"
        autoComplete="name"
        onChange={(fullNames, fullName) => set({ fullNames, fullName })}
      />
      <Choices
        label="Emails"
        tip="The marked one goes on your resumes. On a job’s resume you can pick another of these for that job."
        noun="email"
        type="email"
        values={draft.emails}
        chosen={draft.email}
        placeholder="you@example.com"
        autoComplete="email"
        onChange={(emails, email) => set({ emails: emails.map((e) => e.trim()), email: email.trim() })}
      />

      <div className="flex flex-col gap-2">
        <span className="text-[13px] text-muted-foreground">Links</span>
        {draft.links.map((link, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              className={cn(INPUT, 'w-36 shrink-0')}
              value={link.label}
              onChange={(e) => setLink(i, { label: e.target.value })}
              placeholder="LinkedIn"
              aria-label={`Name of link ${i + 1}`}
            />
            <input
              className={cn(INPUT, 'min-w-0 flex-1')}
              value={link.url}
              onChange={(e) => setLink(i, { url: e.target.value.trim() })}
              placeholder="https://www.linkedin.com/in/…"
              aria-label={`Address of link ${i + 1}`}
              inputMode="url"
            />
            <IconTip label="Remove this link">
              <button
                type="button"
                className={cn(ICON_BTN, 'hover:text-bad')}
                onClick={() => set({ links: draft.links.filter((_, j) => j !== i) })}
                aria-label={`Remove link ${link.label || i + 1}`}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </IconTip>
          </div>
        ))}
        {draft.links.length < 6 && (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => set({ links: [...draft.links, { label: '', url: 'https://' }] })}
          >
            <Plus aria-hidden /> Add a link
          </Button>
        )}
      </div>

      {save.isError && (
        <p role="alert" className="text-sm text-bad">
          {save.error instanceof ApiError ? save.error.message : 'Could not reach the API. Your changes are still here.'}
        </p>
      )}
      </div>
      {work}
      </div>
    </section>
  )
}

// A short list of values, one marked as the one resumes use by default: my
// names, my emails. Changing the marked value keeps it marked
function Choices({
  label,
  tip,
  noun,
  type = 'text',
  values,
  chosen,
  placeholder,
  autoComplete,
  onChange,
}: {
  label: string
  tip: string
  noun: string
  type?: 'text' | 'email'
  values: string[]
  chosen: string
  placeholder: string
  autoComplete: string
  onChange: (values: string[], chosen: string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 flex items-center gap-2 text-[13px] text-muted-foreground">
        {label}
        <InfoTip label={`About ${label.toLowerCase()}`}>{tip}</InfoTip>
      </legend>
      {values.map((value, i) => (
        <div key={i} className="flex items-center gap-2">
          <IconTip label={chosen === value ? 'On your resumes' : 'Put this one on your resumes'}>
            <input
              type="radio"
              name={`resume-${noun}`}
              className="size-4 shrink-0 accent-[var(--primary)]"
              checked={chosen === value}
              onChange={() => onChange(values, value)}
              aria-label={`Use ${value || `${noun} ${i + 1}`} on resumes`}
            />
          </IconTip>
          <input
            className={cn(INPUT, 'min-w-0 flex-1')}
            type={type}
            value={value}
            onChange={(e) => {
              const next = values.map((v, j) => (j === i ? e.target.value : v))
              onChange(next, chosen === value ? e.target.value : chosen)
            }}
            placeholder={placeholder}
            aria-label={`${label.slice(0, -1)} ${i + 1}`}
            autoComplete={i === 0 ? autoComplete : 'off'}
          />
          <IconTip label={`Remove this ${noun}`}>
            <button
              type="button"
              className={cn(ICON_BTN, 'hover:text-bad')}
              onClick={() => onChange(values.filter((_, j) => j !== i), chosen)}
              aria-label={`Remove ${value || `${noun} ${i + 1}`}`}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </IconTip>
        </div>
      ))}
      {values.length < 5 && (
        <Button variant="outline" size="sm" className="self-start" onClick={() => onChange([...values, ''], chosen)}>
          <Plus aria-hidden /> Add {noun === 'email' ? 'an email' : 'a name'}
        </Button>
      )}
    </fieldset>
  )
}
