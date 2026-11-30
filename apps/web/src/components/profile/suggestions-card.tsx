import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { jobsKey } from '@/lib/jobs'
import { FACT_KINDS, LEVELS, profileKey, ROLE_LEVELS, type Profile } from '@/lib/profile'
import {
  acceptSuggestion,
  fetchSuggestions,
  rejectSuggestion,
  suggestionsKey,
  type DraftFact,
  type DraftRole,
  type DraftSkill,
  type Suggestion,
} from '@/lib/suggestions'
import { BTN_PLAIN, BTN_SM, CARD, CHIP, INPUT, SELECT } from '@/lib/styles'
import { cn } from '@/lib/utils'

const GROUPS: [Suggestion['kind'], string][] = [
  ['fact', 'Facts'],
  ['skill', 'Skills'],
  ['role', 'Target roles'],
]

// What the AI suggested from my CVs, waiting for me (M7). Each item is
// accepted as it is, edited then accepted, or rejected; only an accepted
// one goes into the profile, and a rejected one never comes back. Hidden
// while there is nothing to review.
//
// `dirty`: the profile page has unsaved edits. Accepting saves the profile
// on the server, which would make those edits stale, so it waits for them
// to be saved or discarded.
export function SuggestionsCard({ dirty }: { dirty: boolean }) {
  const queryClient = useQueryClient()
  const suggestions = useQuery({ queryKey: suggestionsKey, queryFn: fetchSuggestions })
  const [editing, setEditing] = useState<number | null>(null)

  const after = (profile?: Profile) => {
    // The page's draft follows the saved profile while it has no edits
    if (profile) queryClient.setQueryData(profileKey, profile)
    void queryClient.invalidateQueries({ queryKey: suggestionsKey })
    // A new fact, skill or role counts in every job's fit
    if (profile) void queryClient.invalidateQueries({ queryKey: jobsKey })
  }
  const accept = useMutation({
    mutationFn: ({ id, data }: { id: number; data?: Suggestion['data'] }) => acceptSuggestion(id, data),
    onSuccess: ({ profile }) => {
      setEditing(null)
      after(profile)
    },
  })
  const reject = useMutation({
    mutationFn: rejectSuggestion,
    onSuccess: () => after(),
  })

  if (suggestions.isError) {
    return (
      <section className={CARD}>
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-bad-bg px-4 py-[11px] text-sm">
          <span>
            <b className="text-bad">Could not load the suggestions from your CVs.</b> The API did not answer.
          </span>
          <Button size="sm" variant="outline" onClick={() => suggestions.refetch()}>
            Try again
          </Button>
        </div>
      </section>
    )
  }
  const list = suggestions.data ?? []
  if (!list.length) return null
  const busy = accept.isPending || reject.isPending
  const failed = accept.error ?? reject.error

  return (
    <section className={CARD} aria-labelledby="suggestions-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="suggestions-title" className="text-[17px]">
          From your CVs · {list.length} to review
        </h2>
        <span className="text-[12px] font-bold tracking-[.05em] text-primary uppercase">Read by AI</span>
      </div>
      <p className="text-[13px] text-muted-foreground">
        Check each one against your CV. Accepting puts it in your profile; the AI can misread dates or numbers.
      </p>
      {dirty && (
        <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">
          Save or discard your profile changes first: accepting saves your profile.
        </p>
      )}
      {failed && (
        <p role="alert" className="text-[13px] text-bad">
          {failed instanceof ApiError ? failed.message : 'Could not reach the API. Nothing changed.'}
        </p>
      )}

      {GROUPS.map(([kind, title]) => {
        const items = list.filter((s) => s.kind === kind)
        if (!items.length) return null
        return (
          <div key={kind} className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-muted-foreground">
              {title} · {items.length}
            </h3>
            {items.map((s) => (
              <div key={s.id} className="flex flex-col gap-2 rounded-[10px] border px-3 py-2.5">
                {editing === s.id ? (
                  <EditForm
                    suggestion={s}
                    disabled={busy || dirty}
                    saving={accept.isPending && accept.variables?.id === s.id}
                    onCancel={() => setEditing(null)}
                    onAccept={(data) => accept.mutate({ id: s.id, data })}
                  />
                ) : (
                  <>
                    <Item suggestion={s} />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={cn(BTN_SM, BTN_PLAIN)}
                        disabled={busy || dirty}
                        onClick={() => accept.mutate({ id: s.id })}
                        aria-label={`Accept ${label(s)}`}
                      >
                        <StableLabel variants={[<><Loader2 className="size-3 animate-spin" aria-hidden />Accept</>]}>
                          {accept.isPending && accept.variables?.id === s.id && (
                            <Loader2 className="size-3 animate-spin" aria-hidden />
                          )}
                          Accept
                        </StableLabel>
                      </button>
                      <button
                        type="button"
                        className={cn(BTN_SM, BTN_PLAIN)}
                        disabled={busy}
                        onClick={() => setEditing(s.id)}
                        aria-label={`Edit ${label(s)}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={cn(BTN_SM, BTN_PLAIN)}
                        disabled={busy}
                        onClick={() => reject.mutate(s.id)}
                        aria-label={`Reject ${label(s)}`}
                      >
                        Reject
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )
      })}
    </section>
  )
}

const label = (s: Suggestion) => (s.kind === 'fact' ? s.data.text : s.kind === 'skill' ? s.data.name : s.data.title)

// One suggestion as read: the item, then where it came from
function Item({ suggestion: s }: { suggestion: Suggestion }) {
  const from = s.cv ? `from ${s.cv.filename}` : 'from a deleted CV'
  if (s.kind === 'fact') {
    const kind = FACT_KINDS.find(([k]) => k === s.data.kind)?.[1] ?? s.data.kind
    return (
      <div className="flex flex-col gap-1">
        <span>{s.data.text}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
          {kind} · {from}
          {s.data.skills.map((skill) => (
            <span key={skill} className={CHIP}>
              {skill}
            </span>
          ))}
        </span>
      </div>
    )
  }
  if (s.kind === 'skill') {
    return (
      <div className="flex flex-col gap-1">
        <span>
          <b className="font-semibold">{s.data.name}</b> · {s.data.level}
        </span>
        <span className="text-[12.5px] text-faint">
          {s.data.evidence ? `Seen in: ${s.data.evidence}` : 'No place in the CV given'} · {from}
        </span>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <span>
        <b className="font-semibold">{s.data.title}</b> · {s.data.level}
      </span>
      <span className="text-[12.5px] text-faint">
        {s.data.reason} · {from}
      </span>
    </div>
  )
}

// The item's fields, to fix before accepting: what I'd type on the profile
// page. The API checks the same limits (a fact of 10 characters or more).
function EditForm({
  suggestion: s,
  disabled,
  saving,
  onCancel,
  onAccept,
}: {
  suggestion: Suggestion
  disabled: boolean
  saving: boolean
  onCancel: () => void
  onAccept: (data: Suggestion['data']) => void
}) {
  const [data, setData] = useState<Suggestion['data']>(s.data)
  const id = `suggestion-${s.id}`
  const tooShort = s.kind === 'fact' && (data as DraftFact).text.trim().length < 10

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!tooShort) onAccept(data)
      }}
    >
      {s.kind === 'fact' && (
        <>
          <label htmlFor={`${id}-kind`} className="text-[13px] text-muted-foreground">
            Kind
          </label>
          <select
            id={`${id}-kind`}
            className={SELECT}
            value={(data as DraftFact).kind}
            onChange={(e) => setData({ ...(data as DraftFact), kind: e.target.value as DraftFact['kind'] })}
          >
            {FACT_KINDS.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-text`} className="text-[13px] text-muted-foreground">
            Fact
          </label>
          <textarea
            id={`${id}-text`}
            rows={3}
            className={cn(INPUT, 'w-full resize-y')}
            maxLength={2000}
            value={(data as DraftFact).text}
            onChange={(e) => setData({ ...(data as DraftFact), text: e.target.value })}
          />
          {tooShort && <span className="text-[12.5px] text-warn">At least 10 characters, as on your profile.</span>}
        </>
      )}
      {s.kind === 'skill' && (
        <div className="flex flex-wrap gap-2">
          <div className="flex min-w-0 flex-[1_1_180px] flex-col gap-1">
            <label htmlFor={`${id}-name`} className="text-[13px] text-muted-foreground">
              Skill
            </label>
            <input
              id={`${id}-name`}
              className={INPUT}
              maxLength={60}
              value={(data as DraftSkill).name}
              onChange={(e) => setData({ ...(data as DraftSkill), name: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-level`} className="text-[13px] text-muted-foreground">
              Level
            </label>
            <select
              id={`${id}-level`}
              className={SELECT}
              value={(data as DraftSkill).level}
              onChange={(e) => setData({ ...(data as DraftSkill), level: e.target.value as DraftSkill['level'] })}
            >
              {LEVELS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {s.kind === 'role' && (
        <div className="flex flex-wrap gap-2">
          <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1">
            <label htmlFor={`${id}-title`} className="text-[13px] text-muted-foreground">
              Role
            </label>
            <input
              id={`${id}-title`}
              className={INPUT}
              maxLength={80}
              value={(data as DraftRole).title}
              onChange={(e) => setData({ ...(data as DraftRole), title: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-role-level`} className="text-[13px] text-muted-foreground">
              Level
            </label>
            <select
              id={`${id}-role-level`}
              className={SELECT}
              value={(data as DraftRole).level}
              onChange={(e) => setData({ ...(data as DraftRole), level: e.target.value })}
            >
              {ROLE_LEVELS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" type="submit" disabled={disabled || tooShort}>
          <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Accept</>]}>
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            Accept
          </StableLabel>
        </Button>
        <Button size="sm" type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
