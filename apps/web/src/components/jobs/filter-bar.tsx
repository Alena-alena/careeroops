import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { activeCount, BLANK, type FeedFilters } from '@/lib/feed-filters'
import { POSTED, STATUSES, type Facets } from '@/lib/jobs'
import { cn } from '@/lib/utils'

type Props = {
  filters: FeedFilters
  onChange: (next: FeedFilters) => void
  // Undefined while the counts load: the bar works, the numbers wait
  facets: Facets | undefined
}

// The prototype's sticky filter panel: search, quick filters, a row of
// filter buttons with popovers, and "N of M jobs". Quick filters set the same
// state the popovers do, so the two always agree.
export function FilterBar({ filters, onChange, facets }: Props) {
  const set = (patch: Partial<FeedFilters>) => onChange({ ...filters, ...patch })
  // A status with no jobs has no row in the facet: that is 0, not unknown
  const statusCount = (value: string) =>
    facets ? (facets.statuses.find((s) => s.value === value)?.count ?? 0) : undefined
  const n = activeCount(filters)

  return (
    <div className="sticky top-0 z-10 -mx-6 space-y-3 border-b bg-background/95 px-6 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={filters.q} onChange={(q) => set({ q })} />
        <Quick on={filters.fresh} count={facets?.new} onClick={() => set({ fresh: !filters.fresh })}>
          New in the last sync
        </Quick>
        <Quick
          on={filters.status === 'applied'}
          count={statusCount('applied')}
          onClick={() => set({ status: filters.status === 'applied' ? null : 'applied' })}
        >
          Applied
        </Quick>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Filters">
        <FilterPill
          label="Posted"
          value={POSTED.find(([v]) => v === filters.posted)?.[1]}
          onClear={() => set({ posted: null })}
        >
          {[[null, 'Any time'] as const, ...POSTED].map(([value, label]) => (
            <Option
              key={label}
              radio
              on={filters.posted === value}
              count={value ? facets?.posted[value] : undefined}
              onClick={() => set({ posted: value })}
            >
              {label}
            </Option>
          ))}
        </FilterPill>

        <FilterPill
          label="My status"
          value={
            filters.status === 'none'
              ? 'Not marked'
              : (STATUSES.find(([v]) => v === filters.status)?.[1] ??
                (filters.hideSkipped ? undefined : 'incl. Not interested'))
          }
          onClear={() => set({ status: null, hideSkipped: true })}
        >
          {[[null, 'Any status'] as const, ...STATUSES, ['none', 'Not marked'] as const].map(([value, label]) => (
            <Option
              key={label}
              radio
              on={filters.status === value}
              count={value ? statusCount(value) : undefined}
              onClick={() => set({ status: value })}
            >
              {label}
            </Option>
          ))}
          <label className="flex items-center justify-between gap-3 px-2 pt-2 text-sm">
            Hide “Not interested” jobs
            <Switch checked={filters.hideSkipped} onCheckedChange={(hideSkipped) => set({ hideSkipped })} />
          </label>
          <p className="px-2 text-xs text-faint">
            On by default, so jobs you rejected don’t come back. Picking “Not interested” above shows them anyway.
          </p>
        </FilterPill>

        <FilterPill
          label="Company"
          value={
            filters.company.length === 0
              ? undefined
              : filters.company.length <= 2
                ? filters.company.map((id) => facets?.companies.find((c) => c.id === id)?.name ?? `#${id}`).join(', ')
                : `${filters.company.length} selected`
          }
          onClear={() => set({ company: [] })}
        >
          <CompanyOptions filters={filters} facets={facets} onChange={(company) => set({ company })} />
        </FilterPill>

        <FilterPill
          label="More"
          value={filters.closed ? '1' : undefined}
          separator=" · "
          onClear={() => set({ closed: false })}
        >
          <label className="flex items-center justify-between gap-3 px-2 py-1 text-sm">
            Show closed jobs
            <Switch checked={filters.closed} onCheckedChange={(closed) => set({ closed })} />
          </label>
          <p className="px-2 text-xs text-faint">Jobs that left their board. Your status and notes on them are kept.</p>
        </FilterPill>

        <span className="ml-auto text-sm text-muted-foreground" aria-live="polite">
          {facets && (
            <>
              <b className="text-foreground">{facets.matching}</b> of {facets.all} jobs
            </>
          )}
          {n > 0 && (
            <>
              {' · '}
              <Button variant="link" size="xs" className="h-auto p-0" onClick={() => onChange(BLANK)}>
                Reset all
              </Button>
            </>
          )}
        </span>
      </div>
    </div>
  )
}

// The text reaches the URL (and the API) only after a pause in typing, not
// on every key
function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const [text, setText] = useState(value)
  // The last text sent up. When `value` comes back as that, it is our own
  // echo and the box keeps what was typed since; anything else (Reset all,
  // the Back button) replaces the text.
  const sent = useRef(value)
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value
      setText(value)
    }
  }, [value])
  // The latest onChange, without restarting the timer each time the parent
  // renders (a new arrow function every render)
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  useEffect(() => {
    if (text === sent.current) return
    const timer = setTimeout(() => {
      sent.current = text
      latest.current(text)
    }, 300)
    return () => clearTimeout(timer)
  }, [text])
  return (
    <Input
      type="search"
      value={text}
      onChange={(e) => setText(e.target.value)}
      placeholder="Search title or company"
      aria-label="Search jobs"
      className="w-64"
    />
  )
}

function Quick({
  on,
  count,
  onClick,
  children,
}: {
  on: boolean
  count: number | undefined
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      size="sm"
      variant={on ? 'secondary' : 'outline'}
      aria-pressed={on}
      onClick={onClick}
      className="rounded-full"
    >
      {on && <Check aria-hidden />}
      {children}
      {count !== undefined && <span className="text-faint tabular-nums">{count}</span>}
    </Button>
  )
}

function FilterPill({
  label,
  value,
  separator = ': ',
  onClear,
  children,
}: {
  label: string
  // What is picked, shown on the button; undefined when the filter is off
  value: string | undefined
  separator?: string
  onClear: () => void
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant={value ? 'secondary' : 'outline'} className="rounded-full">
          {/* One element: the button puts a gap between its children, and
              "Company : Netlify" would get a space before the colon */}
          <span className="max-w-56 truncate">
            {label}
            {value && (
              <span className="font-normal">
                {separator}
                {value}
              </span>
            )}
          </span>
          <ChevronDown aria-hidden className="opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-1 p-2" aria-label={`${label} filter`}>
        {children}
        {value && (
          <div className="flex justify-end border-t pt-2">
            <Button size="xs" variant="link" onClick={onClear}>
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function Option({
  on,
  radio,
  count,
  onClick,
  children,
}: {
  on: boolean
  radio?: boolean
  count: number | undefined
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role={radio ? 'radio' : 'checkbox'}
      aria-checked={on}
      onClick={onClick}
      // Nothing to show under the other filters: dimmed, still clickable to
      // turn an already picked option off
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
        count === 0 && !on && 'text-faint',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-4 shrink-0 items-center justify-center border',
          radio ? 'rounded-full' : 'rounded',
          on && 'border-primary bg-primary text-primary-foreground',
        )}
      >
        {on && <Check className="size-3" />}
      </span>
      <span className="flex-1 truncate">{children}</span>
      {count !== undefined && <small className="text-faint tabular-nums">{count}</small>}
    </button>
  )
}

// Searchable, since the company list grows with every source
function CompanyOptions({
  filters,
  facets,
  onChange,
}: {
  filters: FeedFilters
  facets: Facets | undefined
  onChange: (company: number[]) => void
}) {
  const [q, setQ] = useState('')
  // Picked companies stay listed even when no job matches the other filters
  const listed = facets?.companies ?? []
  const missing = filters.company
    .filter((id) => !listed.some((c) => c.id === id))
    .map((id) => ({ id, name: `#${id}`, count: 0 }))
  const rows = [...listed, ...missing].filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
  const toggle = (id: number) =>
    onChange(filters.company.includes(id) ? filters.company.filter((x) => x !== id) : [...filters.company, id])
  return (
    <>
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search companies"
        aria-label="Search companies"
        className="mb-1"
      />
      <div className="max-h-64 overflow-y-auto" role="group" aria-label="Companies">
        {rows.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-faint">
            {facets ? `No company matches “${q}”.` : 'Loading companies…'}
          </p>
        ) : (
          rows.map((c) => (
            <Option key={c.id} on={filters.company.includes(c.id)} count={c.count} onClick={() => toggle(c.id)}>
              {c.name}
            </Option>
          ))
        )}
      </div>
    </>
  )
}
