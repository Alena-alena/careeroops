import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { InfoTip } from '@/components/info-tip'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import {
  addSource,
  catalogKey,
  checkLinks,
  fetchCatalog,
  requestAggregator,
  searchLabel,
  sourcesKey,
  wishAggregator,
  type BatchItem,
  type Source,
} from '@/lib/sources'
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM, CARD, INPUT, PILL } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The API refuses wider searches (MAX_SEARCH_JOBS in himalayas.adapter.ts):
// a job past the last page read would look gone and be closed
const MAX_JOBS = 300
const SENIORITY = ['Entry-level', 'Mid-level', 'Senior'] as const

// The prototype's categories added in one click: Himalayas has none, so
// these are ready searches, picked under the 300 limit (27 Nov: 172 to 276
// jobs each) for a frontend engineer moving to AI work in Poland
const PRESETS: [label: string, q: string, seniority: string[]][] = [
  ['Frontend', 'frontend', []],
  ['React, senior', 'react', ['Senior']],
  ['TypeScript, senior', 'typescript', ['Senior']],
  ['Full stack, senior', 'full stack', ['Senior']],
  ['Angular, senior', 'angular', ['Senior']],
  ['JavaScript, senior', 'javascript', ['Senior']],
  ['Node.js', 'node', []],
  ['Tech lead', 'tech lead', []],
  ['AI engineer', 'ai engineer', []],
  ['LLM', 'llm', []],
]
// The search as the API keeps it (keys in its order, lower-case keywords),
// to tell a preset already on the radar
const presetBoardId = (q: string, seniority: string[]) =>
  new URLSearchParams({ q, country: 'PL', ...(seniority.length ? { seniority: seniority.join(',') } : {}) }).toString()

// The search as the API's own link: the add flow reads it like any board
// link, and the API keeps it as the source's canonical search
function searchLink(q: string, country: string, seniority: string[]): string {
  const params = new URLSearchParams()
  if (q.trim()) params.set('q', q.trim())
  if (country.trim()) params.set('country', country.trim())
  if (seniority.length) params.set('seniority', seniority.join(','))
  return `https://himalayas.app/jobs/api/search?${params}`
}

// The prototype's Aggregators card: boards that collect postings from many
// companies. Himalayas is the one supported; a source is a saved search.
export function Aggregators({ sources }: { sources: Source[] }) {
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [country, setCountry] = useState('PL')
  const [seniority, setSeniority] = useState<string[]>([])
  // The check's answer for the link it was asked about: a changed field hides it
  const [checked, setChecked] = useState<{ link: string; item: BatchItem } | null>(null)

  const searches = sources.filter((s) => s.provider === 'himalayas')
  const link = searchLink(q, country, seniority)
  const result = checked?.link === link ? checked.item : null
  const empty = !q.trim() && !country.trim()

  const check = useMutation({
    mutationFn: () => checkLinks([link]),
    onSuccess: ([item]) => setChecked({ link, item }),
  })
  const add = useMutation({
    mutationFn: () => addSource(link),
    onSuccess: () => {
      setChecked(null)
      setQ('')
      return queryClient.invalidateQueries({ queryKey: sourcesKey })
    },
  })
  // One click on a preset: check it, and add it if it is narrow enough
  const [presetNote, setPresetNote] = useState<string | null>(null)
  const addPreset = useMutation({
    mutationFn: async ([label, pq, ps]: (typeof PRESETS)[number]) => {
      const presetLink = searchLink(pq, 'PL', ps)
      const [item] = await checkLinks([presetLink])
      if (item.status === 'found' && item.jobCount <= MAX_JOBS) {
        await addSource(presetLink)
        return null
      }
      return `${label}: ${resultText(item)}`
    },
    onSuccess: (note) => {
      setPresetNote(note)
      return queryClient.invalidateQueries({ queryKey: sourcesKey })
    },
  })

  // The wishlist: known aggregators without an adapter, and requests
  const catalog = useQuery({ queryKey: catalogKey, queryFn: fetchCatalog })
  const refreshCatalog = () => queryClient.invalidateQueries({ queryKey: catalogKey })
  const wish = useMutation({ mutationFn: wishAggregator, onSuccess: refreshCatalog })
  const [requestOpen, setRequestOpen] = useState(false)
  const [requestName, setRequestName] = useState('')
  const [requestWhy, setRequestWhy] = useState('')
  const request = useMutation({
    mutationFn: () => requestAggregator(requestName.trim(), requestWhy.trim()),
    onSuccess: () => {
      setRequestName('')
      setRequestWhy('')
      setRequestOpen(false)
      return refreshCatalog()
    },
  })

  const error = check.error ?? add.error ?? addPreset.error ?? wish.error ?? request.error

  return (
    // More room between its parts (on the radar, ready searches, your own,
    // other sites) than inside them, so each reads as its own group
    <section className={cn(CARD, 'gap-6')}>
      <div className="flex flex-col gap-1">
        <h2 className="text-[17px]">Searches on job sites</h2>
        <p className="text-sm text-muted-foreground">
          Aggregators such as Himalayas list jobs from many companies. Instead of one company’s board, the radar runs a
          saved search there every day; each search is one row in the list above.
        </p>
      </div>
      {/* Two plain groups: what the radar already runs (green, as a ✓ is
          everywhere), and ready searches to add in one click */}
      {searches.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <b className="text-sm font-semibold">On the radar</b>
          <div className="flex flex-wrap gap-1.5">
            {searches.map((s) => (
              <span key={s.id} className={cn(PILL, 'bg-ok-bg font-normal text-ok')}>
                ✓ {PRESETS.find(([, pq, ps]) => s.boardId === presetBoardId(pq, ps))?.[0].concat(' · PL') ?? searchLabel(s.boardId)}
              </span>
            ))}
          </div>
        </div>
      )}
      {PRESETS.some(([, pq, ps]) => !searches.some((s) => s.boardId === presetBoardId(pq, ps))) && (
        <div className="flex flex-col gap-1.5">
          <b className="text-sm font-semibold">Add a ready search · Poland</b>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.filter(([, pq, ps]) => !searches.some((s) => s.boardId === presetBoardId(pq, ps))).map((preset) => {
              const [label] = preset
              return (
                <button
                  key={label}
                  type="button"
                  className={cn(BTN_SM, BTN_PLAIN)}
                  disabled={addPreset.isPending}
                  onClick={() => addPreset.mutate(preset)}
                  aria-label={`Add the Himalayas search ${label} in Poland`}
                >
                  {addPreset.isPending && addPreset.variables?.[0] === label ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    '+'
                  )}{' '}
                  {label}
                </button>
              )
            })}
          </div>
          {presetNote && <p className="text-sm text-muted-foreground">{presetNote}</p>}
        </div>
      )}

      {/* Your own search, in a panel of its own so the fields don't run into
          the chips above */}
      <div className="flex flex-col gap-3 rounded-[10px] bg-muted px-4 py-3.5">
      <b className="text-sm font-semibold">Or make your own</b>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-48 flex-[2_1_220px] flex-col gap-1 text-sm font-semibold">
          Keywords
          <input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder="typescript, applied ai" />
        </label>
        <div className="flex w-36 flex-col gap-1 text-sm font-semibold">
          <span className="flex items-center gap-1.5">
            <label htmlFor="agg-country">Country</label>
            <InfoTip label="About country">A code (PL) or a name. Jobs open worldwide are included too.</InfoTip>
          </span>
          <input
            id="agg-country"
            className={INPUT}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="PL"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-sm font-semibold" id="agg-seniority">
            Seniority
          </span>
          {/* Several picks allowed: toggle chips, as the work formats on Profile */}
          <div role="group" aria-labelledby="agg-seniority" className="flex h-[38px] items-center gap-1.5">
            {SENIORITY.map((level) => {
              const on = seniority.includes(level)
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={on}
                  className={cn(BTN, 'h-[38px] px-3.5', on ? BTN_ON : BTN_PLAIN)}
                  onClick={() => setSeniority(on ? seniority.filter((l) => l !== level) : [...seniority, level])}
                >
                  {level}
                </button>
              )
            })}
          </div>
        </div>
        <Button className="h-[38px]" disabled={empty || check.isPending || add.isPending} onClick={() => check.mutate()}>
          {/* The spinner's room is kept: Keywords takes the rest of the row and
              would shrink each time it shows */}
          <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Check</>]}>
            {check.isPending && <Loader2 className="animate-spin" aria-hidden />}
            Check
          </StableLabel>
        </Button>
      </div>
      </div>

      {result && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[9px] bg-muted px-3.5 py-2.5 text-sm">
          <span>{resultText(result)}</span>
          {result.status === 'found' && result.jobCount <= MAX_JOBS && (
            <Button size="sm" disabled={add.isPending} onClick={() => add.mutate()}>
              <StableLabel className="gap-1" variants={[<><Loader2 className="animate-spin" aria-hidden />Add this search</>]}>
                {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
                Add this search
              </StableLabel>
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error instanceof ApiError ? error.message : 'Could not reach the API'}
        </p>
      )}

      {/* The prototype's wishlist row, folded away: it is about what comes
          next, not what to do now */}
      <details className="rounded-[10px] bg-muted px-4 py-2.5 text-sm">
        <summary className="font-medium text-foreground">Other job sites</summary>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Only Himalayas is read today. Each other site needs its own reader in the API, about half a day of work: vote
          for the ones you want, and the most wanted comes next. LinkedIn and Indeed won’t come: they forbid reading their
          jobs this way. Jobs from Himalayas open on its site, and Apply goes through it, as its terms ask.
        </p>
      {catalog.data && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {catalog.data.known.map((a) =>
            a.wished ? (
              <span key={a.name} className={cn(PILL, 'bg-muted font-normal text-muted-foreground')} title={a.note}>
                ✓ {a.name} · voted
              </span>
            ) : (
              <button
                key={a.name}
                type="button"
                className={cn(BTN_SM, BTN_PLAIN)}
                title={a.note}
                disabled={wish.isPending}
                onClick={() => wish.mutate(a.name)}
              >
                + Vote for {a.name}
              </button>
            ),
          )}
          {catalog.data.requests.map((r) => (
            <span
              key={r.name}
              className={cn(PILL, 'bg-muted font-normal text-muted-foreground')}
              title={r.why ?? 'Not reviewed yet'}
            >
              {r.name} · requested
            </span>
          ))}
        </div>
      )}
      {requestOpen ? (
        // The prototype's request form
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-[2_1_240px] flex-col gap-1 text-sm font-semibold">
            Aggregator name or link
            <input
              className={INPUT}
              value={requestName}
              onChange={(e) => setRequestName(e.target.value)}
              placeholder="https://startup.jobs"
            />
          </label>
          <label className="flex flex-[2_1_240px] flex-col gap-1 text-sm font-semibold">
            Why it would help (optional)
            <input
              className={INPUT}
              value={requestWhy}
              onChange={(e) => setRequestWhy(e.target.value)}
              placeholder="Lots of EU remote frontend roles"
            />
          </label>
          <Button variant="outline" disabled={!requestName.trim() || request.isPending} onClick={() => request.mutate()}>
            Request it
          </Button>
        </div>
      ) : (
        <button type="button" className={cn(BTN_SM, BTN_PLAIN, 'mt-2 self-start')} onClick={() => setRequestOpen(true)}>
          + Suggest another site
        </button>
      )}
      </details>
    </section>
  )
}

function resultText(item: BatchItem): string {
  switch (item.status) {
    case 'found':
      return item.jobCount > MAX_JOBS
        ? `${item.jobCount} jobs match: too wide, the radar reads up to ${MAX_JOBS}. Add keywords or pick a seniority.`
        : item.jobCount === 0
          ? 'No jobs match right now. You can still add it: the radar checks it every day.'
          : `${item.jobCount} ${item.jobCount === 1 ? 'job matches' : 'jobs match'}.`
    case 'duplicate':
      return 'This search is already on the radar.'
    case 'unavailable':
      return 'Himalayas did not answer. Check again in a minute.'
    default:
      return 'This search can’t be read. Add keywords or a country.'
  }
}
