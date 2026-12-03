import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { InfoTip } from '@/components/info-tip'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { Checkbox } from '@/components/ui/checkbox'
import {
  addSource,
  AGGREGATORS,
  PROVIDER_NAME,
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
import { BTN, BTN_ON, BTN_PLAIN, BTN_SM, CARD, INPUT, PILL, SEG, SEG_ITEM, SEG_ON } from '@/lib/styles'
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

// The job sites a search can run on, and the fields each one's search has
type Site = 'himalayas' | 'remotive' | 'jobicy' | 'remoteok' | 'arbeitnow' | 'workable' | 'djinni'
// senior: Djinni's 3+ and 5+ years of experience
type Fields = { q: string; country: string; seniority: string[]; only: boolean; senior: boolean }

const SITES: { id: Site; name: string; about: string }[] = [
  { id: 'himalayas', name: 'Himalayas', about: 'Remote jobs worldwide, by keywords, country and seniority.' },
  { id: 'remotive', name: 'Remotive', about: 'Remote jobs. Its public feed is small, the few dozen newest jobs a day after they are posted; your words filter it.' },
  { id: 'jobicy', name: 'Jobicy', about: 'Remote jobs of the last 7 days, by tags and region.' },
  { id: 'remoteok', name: 'Remote OK', about: 'The newest remote jobs with one tag.' },
  { id: 'arbeitnow', name: 'Arbeitnow', about: 'Jobs in Germany and Europe. Its feed has no search: the radar reads the newest jobs and keeps the ones your words match.' },
  { id: 'workable', name: 'Workable', about: 'Every company on Workable at once, by keywords and a place: many Polish software houses and staffing firms post only there.' },
  {
    id: 'djinni',
    name: 'Djinni',
    about:
      'The Ukrainian tech job site, by keywords. It says how many people applied to each job: the feed shows it, and Few applicants picks the jobs with the best chance. Apply on Djinni, with a free candidate account.',
  },
]

const START: Fields = { q: '', country: 'PL', seniority: [], only: true, senior: true }

// The search as the site's own API link: the add flow reads it like any
// board link, and the API keeps it as the source's canonical search
function searchLink(site: Site, f: Fields): string {
  const p = new URLSearchParams()
  const q = f.q.trim()
  switch (site) {
    case 'himalayas':
      if (q) p.set('q', q)
      if (f.country.trim()) p.set('country', f.country.trim())
      if (f.seniority.length) p.set('seniority', f.seniority.join(','))
      return `https://himalayas.app/jobs/api/search?${p}`
    case 'remotive':
      if (q) p.set('search', q)
      if (f.only) p.set('category', 'software-dev')
      return `https://remotive.com/api/remote-jobs?${p}`
    case 'jobicy':
      if (q) p.set('tag', q.split(/[\s,]+/).join(','))
      if (f.country.trim()) p.set('geo', f.country.trim().toLowerCase())
      if (f.only) p.set('industry', 'engineering')
      return `https://jobicy.com/api/jobs?${p}`
    case 'remoteok':
      if (q) p.set('tag', q.split(/\s+/)[0])
      return `https://remoteok.com/api?${p}`
    case 'arbeitnow':
      if (q) p.set('q', q)
      if (f.country.trim()) p.set('location', f.country.trim())
      if (f.only) p.set('remote', 'true')
      return `https://www.arbeitnow.com/api/job-board-api?${p}`
    case 'workable':
      if (q) p.set('query', q)
      if (f.country.trim()) p.set('location', f.country.trim())
      if (f.only) p.set('workplace', 'remote')
      return `https://jobs.workable.com/api/v1/jobs?${p}`
    case 'djinni':
      if (q) p.set('all_keywords', q)
      if (f.senior) p.set('exp_level', '3y,5y')
      if (f.only) p.set('region', 'eu')
      return `https://djinni.co/jobs/?${p}`
  }
}

// Whether a site's search has what it needs to be a search at all
function ready(site: Site, f: Fields): boolean {
  const q = f.q.trim()
  switch (site) {
    case 'himalayas':
      return Boolean(q || f.country.trim())
    case 'remotive':
      return Boolean(q || f.only)
    case 'jobicy':
      return Boolean(q || f.country.trim() || f.only)
    case 'remoteok':
      return Boolean(q)
    case 'arbeitnow':
      return Boolean(q || f.country.trim())
    case 'workable':
    case 'djinni':
      return Boolean(q)
  }
}

// The prototype's Aggregators card: boards that collect postings from many
// companies. Himalayas is the one supported; a source is a saved search.
export function Aggregators({ sources }: { sources: Source[] }) {
  const queryClient = useQueryClient()
  const [site, setSite] = useState<Site>('himalayas')
  const [fields, setFields] = useState<Fields>(START)
  const set = (change: Partial<Fields>) => setFields((f) => ({ ...f, ...change }))
  const { q, country, seniority } = fields
  // The check's answer for the link it was asked about: a changed field hides it
  const [checked, setChecked] = useState<{ link: string; item: BatchItem } | null>(null)

  // Every job-site search on the radar; the presets are Himalayas ones
  const searches = sources.filter((s) => AGGREGATORS.has(s.provider))
  const himalayas = searches.filter((s) => s.provider === 'himalayas')
  const link = searchLink(site, fields)
  const result = checked?.link === link ? checked.item : null
  const empty = !ready(site, fields)
  const siteName = SITES.find((x) => x.id === site)!.name

  const check = useMutation({
    mutationFn: () => checkLinks([link]),
    onSuccess: ([item]) => setChecked({ link, item }),
  })
  const add = useMutation({
    mutationFn: () => addSource(link),
    onSuccess: () => {
      setChecked(null)
      set({ q: '' })
      return queryClient.invalidateQueries({ queryKey: sourcesKey })
    },
  })
  // One click on a preset: check it, and add it if it is narrow enough
  const [presetNote, setPresetNote] = useState<string | null>(null)
  const addPreset = useMutation({
    mutationFn: async ([label, pq, ps]: (typeof PRESETS)[number]) => {
      const presetLink = searchLink('himalayas', { ...START, q: pq, seniority: ps })
      const [item] = await checkLinks([presetLink])
      if (item.status === 'found' && item.jobCount <= MAX_JOBS) {
        await addSource(presetLink)
        return null
      }
      return `${label}: ${resultText(item, 'Himalayas')}`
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
          Job sites such as Himalayas or Remotive list jobs from many companies. Instead of one company’s board, the radar runs a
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
                ✓ {PROVIDER_NAME[s.provider]}:{' '}
                {(s.provider === 'himalayas' && PRESETS.find(([, pq, ps]) => s.boardId === presetBoardId(pq, ps))?.[0].concat(' · PL')) ||
                  searchLabel(s.boardId)}
              </span>
            ))}
          </div>
        </div>
      )}
      {PRESETS.some(([, pq, ps]) => !himalayas.some((s) => s.boardId === presetBoardId(pq, ps))) && (
        <div className="flex flex-col gap-1.5">
          <b className="text-sm font-semibold">Add a ready search · Himalayas, Poland</b>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.filter(([, pq, ps]) => !himalayas.some((s) => s.boardId === presetBoardId(pq, ps))).map((preset) => {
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
      {/* The site first: each one searches by different things */}
      <div className={SEG} role="group" aria-label="Job site">
        {SITES.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={site === x.id}
            className={cn(SEG_ITEM, site === x.id && SEG_ON)}
            onClick={() => {
              setSite(x.id)
              // Each site names places its own way: PL, europe, Berlin
              set({ country: x.id === 'himalayas' ? 'PL' : x.id === 'jobicy' ? 'europe' : x.id === 'workable' ? 'Poland' : '' })
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-[13px] text-muted-foreground">{SITES.find((x) => x.id === site)!.about}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-48 flex-[2_1_220px] flex-col gap-1 text-sm font-semibold">
          {site === 'remoteok' ? 'Tag' : site === 'jobicy' ? 'Tags' : 'Keywords'}
          <input
            className={INPUT}
            value={q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={site === 'remoteok' ? 'react' : site === 'jobicy' ? 'react, typescript' : 'typescript, applied ai'}
          />
        </label>
        {(site === 'himalayas' || site === 'jobicy' || site === 'arbeitnow' || site === 'workable') && (
          <div className="flex w-36 flex-col gap-1 text-sm font-semibold">
            <span className="flex items-center gap-1.5">
              <label htmlFor="agg-country">{site === 'himalayas' ? 'Country' : site === 'jobicy' ? 'Region' : 'Location'}</label>
              <InfoTip label="About where">
                {site === 'himalayas'
                  ? 'A code (PL) or a name. Jobs open worldwide are included too.'
                  : site === 'jobicy'
                    ? 'A region or country as Jobicy names it: europe, emea, poland, germany. Empty: anywhere.'
                    : site === 'workable'
                      ? 'A country or city as Workable names it: Poland, Warsaw. Empty: anywhere.'
                      : 'A city or country in the job’s location: Berlin, Germany. Empty: anywhere.'}
              </InfoTip>
            </span>
            <input
              id="agg-country"
              className={INPUT}
              value={country}
              onChange={(e) => set({ country: e.target.value })}
              placeholder={site === 'himalayas' ? 'PL' : site === 'jobicy' ? 'europe' : site === 'workable' ? 'Poland' : 'Berlin'}
            />
          </div>
        )}
        {site === 'himalayas' && (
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
                    onClick={() => set({ seniority: on ? seniority.filter((l) => l !== level) : [...seniority, level] })}
                  >
                    {level}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {(site === 'remotive' || site === 'jobicy' || site === 'arbeitnow' || site === 'workable') && (
          <label className="flex h-[38px] items-center gap-2 text-sm">
            <Checkbox checked={fields.only} onCheckedChange={(on) => set({ only: on === true })} />
            {site === 'arbeitnow' || site === 'workable' ? 'Remote only' : 'Software jobs only'}
          </label>
        )}
        {site === 'djinni' && (
          <>
            <label className="flex h-[38px] items-center gap-2 text-sm">
              <Checkbox checked={fields.senior} onCheckedChange={(on) => set({ senior: on === true })} />
              3+ years
            </label>
            <span className="flex h-[38px] items-center gap-1.5 text-sm">
              <label className="flex items-center gap-2">
                <Checkbox checked={fields.only} onCheckedChange={(on) => set({ only: on === true })} />
                Open to the EU
              </label>
              <InfoTip label="About Open to the EU">
                Jobs open to people living in the EU, remote or in an office there. Off: Ukraine-only jobs too.
              </InfoTip>
            </span>
          </>
        )}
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
          <span>{resultText(result, siteName)}</span>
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
          The radar reads Himalayas, Remotive, Jobicy, Remote OK, Arbeitnow, Workable and Djinni. Each other site needs
          its own reader in the API: vote for the ones you want, or suggest one, and the most wanted comes next. LinkedIn
          and Indeed won’t come: they forbid reading their jobs this way. A job from a job site opens on that site, and
          Apply goes through it, as its terms ask.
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

function resultText(item: BatchItem, site: string): string {
  switch (item.status) {
    case 'found':
      return item.jobCount > MAX_JOBS
        ? `${item.jobCount} jobs match: too wide, the radar reads up to ${MAX_JOBS}. Add keywords or narrow where.`
        : item.jobCount === 0
          ? 'No jobs match right now. You can still add it: the radar checks it every day.'
          : `${item.jobCount} ${item.jobCount === 1 ? 'job matches' : 'jobs match'} on ${site}.`
    case 'duplicate':
      return 'This search is already on the radar.'
    case 'unavailable':
      return `${site} did not answer. Check again in a minute.`
    default:
      return 'This search can’t be read. Add keywords or say where.'
  }
}
