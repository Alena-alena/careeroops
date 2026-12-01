import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router'
import { StableLabel } from '@/components/stable-label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { activeCount, BLANK, CLOSED_FILTERS, isWorthApplying, type FeedFilters } from '@/lib/feed-filters'
import {
  LEVEL_NAMES,
  LOCATIONS,
  PAY_FILTERS,
  POSTED,
  ROLE_FAMILIES,
  STATUSES,
  VERDICTS,
  WORK_MODE_NAMES,
  type Facets,
} from '@/lib/jobs'
import { BTN_ON, BTN_SM, INPUT, LINK_BTN, MAIN_BLEED_X, MAIN_PAD_X, SEG, SEG_ITEM, SEG_ON, SELECT } from '@/lib/styles'
import { cn } from '@/lib/utils'

type Props = {
  filters: FeedFilters
  onChange: (next: FeedFilters) => void
  // Undefined while the counts load: the bar works, the numbers wait
  facets: Facets | undefined
}

// The prototype's sticky filter panel (.fsticky): search and quick filters,
// then a row of filter pills with popovers and "N of M jobs". Quick filters
// set the same state the popovers do, so the two always agree.
export function FilterBar({ filters, onChange, facets }: Props) {
  const set = (patch: Partial<FeedFilters>) => onChange({ ...filters, ...patch })
  // A status with no jobs has no row in the facet: that is 0, not unknown
  const statusCount = (value: string) =>
    facets ? (facets.statuses.find((s) => s.value === value)?.count ?? 0) : undefined
  const n = activeCount(filters)

  return (
    // Full width: out by the main area's side padding and back in by the same
    <div
      className={cn(
        'sticky top-0 z-10 flex flex-col gap-2.5 border-b bg-background py-2.5',
        MAIN_BLEED_X,
        MAIN_PAD_X,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <SearchBox value={filters.q} onChange={(q) => set({ q })} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick filters">
          <Quick
            on={filters.fresh}
            count={facets?.new}
            tip="Jobs the last sync of their source found"
            onClick={() => set({ fresh: !filters.fresh })}
          >
            New in the last sync
          </Quick>
          <Quick
            on={isWorthApplying(filters)}
            count={facets?.fit && facets.fit.ready + facets.fit.stretch}
            tip="Ready and Stretch jobs: the AI thinks you could apply"
            onClick={() => set({ fit: isWorthApplying(filters) ? [] : ['ready', 'stretch'] })}
          >
            Worth applying
          </Quick>
          <Quick
            on={filters.status === 'applied'}
            count={statusCount('applied')}
            tip="Jobs you marked as Applied"
            onClick={() => set({ status: filters.status === 'applied' ? null : 'applied' })}
          >
            Applied
          </Quick>
        </div>
        {/* The prototype's sort select, at the end of the search row */}
        <select
          aria-label="Sort"
          value={filters.sort}
          onChange={(e) => set({ sort: e.target.value === 'fit' ? 'fit' : 'new' })}
          className={cn(SELECT, 'ml-auto w-auto')}
        >
          <option value="new">Newest first</option>
          <option value="fit" title="By the AI verdict, then by fit score within each verdict">
            Best fit first
          </option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Filters">
        <FilterPill label="Fit" value={picked(filters.fit, VERDICTS)} onClear={() => set({ fit: [] })}>
          <Options label="Fit">
            {VERDICTS.map(([value, label]) => (
              <Option
                key={value}
                on={filters.fit.includes(value)}
                count={facets?.fit?.[value]}
                onClick={() => set({ fit: toggled(filters.fit, value) })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <p className="text-[12.5px] text-faint">
            The AI’s latest verdict on how your profile fits the job. New jobs that pass your rules are assessed after
            they are read; “Not assessed” are the rest.
          </p>
        </FilterPill>

        <FilterPill label="Role" value={picked(filters.role, ROLE_FAMILIES)} onClear={() => set({ role: [] })}>
          <Options label="Role">
            {ROLE_FAMILIES.map(([value, label]) => (
              <Option
                key={value}
                on={filters.role.includes(value)}
                count={facets?.roles?.[value]}
                onClick={() => set({ role: toggled(filters.role, value) })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <AiNote facets={facets} />
        </FilterPill>

        <FilterPill label="Level" value={picked(filters.level, LEVEL_NAMES)} onClear={() => set({ level: [] })}>
          <Options label="Level">
            {LEVEL_NAMES.map(([value, label]) => (
              <Option
                key={value}
                on={filters.level.includes(value)}
                count={facets?.levels?.[value]}
                onClick={() => set({ level: toggled(filters.level, value) })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <p className="text-[12.5px] text-faint">A “Middle/Senior” posting counts for both levels.</p>
          <AiNote facets={facets} />
        </FilterPill>

        <FilterPill
          label="Work format"
          value={WORK_MODE_NAMES.find(([v]) => v === filters.workMode)?.[1]}
          onClear={() => set({ workMode: null })}
        >
          <Options label="Work format">
            {[[null, 'Any format'] as const, ...WORK_MODE_NAMES].map(([value, label]) => (
              <Option
                key={label}
                radio
                on={filters.workMode === value}
                count={value ? facets?.workModes?.[value] : undefined}
                onClick={() => set({ workMode: value })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <p className="text-[12.5px] text-faint">
            As the AI read it from the posting; for a job not read yet, from its title and location line.
          </p>
        </FilterPill>

        <FilterPill
          label="Location"
          value={LOCATIONS.find(([v]) => v === filters.location)?.[1]}
          onClear={() => set({ location: null })}
        >
          <Options label="Location">
            {[[null, 'Any location'] as const, ...LOCATIONS].map(([value, label]) => (
              <Option
                key={label}
                radio
                on={filters.location === value}
                count={value ? facets?.locations?.[value] : undefined}
                onClick={() => set({ location: value })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <p className="text-[12.5px] text-faint">
            {facets?.locations && !Object.values(facets.locations).some(Boolean) ? (
              <>
                Name the countries you can work from in your{' '}
                <Link to="/profile" className="text-primary">
                  profile
                </Link>
                , and each job gets a label.
              </>
            ) : (
              'Read by code from the job’s location line against the countries in your profile.'
            )}
          </p>
        </FilterPill>

        <FilterPill
          label="Pay"
          value={PAY_FILTERS.find(([v]) => v === filters.pay)?.[1]}
          onClear={() => set({ pay: null })}
        >
          <Options label="Pay">
            {[[null, 'Any pay'] as const, ...PAY_FILTERS].map(([value, label]) => (
              <Option
                key={label}
                radio
                on={filters.pay === value}
                count={
                  value === 'stated' ? facets?.pay?.stated : value === 'not_below' ? facets?.pay?.notBelow : undefined
                }
                onClick={() => set({ pay: value })}
              >
                {label}
              </Option>
            ))}
          </Options>
          <p className="text-[12.5px] text-faint">
            “Not below my minimum” hides only jobs whose pay, in your currency at today’s exchange rate, is under the
            minimum of the matched target role in your{' '}
            <Link to="/profile" className="text-primary">
              profile
            </Link>
            . Jobs that don’t say stay.
          </p>
        </FilterPill>

        <FilterPill
          label="Posted"
          value={POSTED.find(([v]) => v === filters.posted)?.[1]}
          onClear={() => set({ posted: null })}
        >
          <Options label="Posted">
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
          </Options>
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
          <Options label="My status">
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
          </Options>
          <Toggle
            label="Hide “Not interested” jobs"
            on={filters.hideSkipped}
            onChange={(hideSkipped) => set({ hideSkipped })}
          />
          <p className="text-[12.5px] text-faint">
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
          value={filters.closed === 'hide' ? undefined : filters.closed === 'only' ? 'Only closed' : 'With closed'}
          separator=" · "
          onClear={() => set({ closed: 'hide' })}
        >
          <span className="text-xs text-faint">Closed jobs</span>
          {/* Three ways, not a toggle: with a couple of closed jobs among
              hundreds, "include" alone looked like nothing happened */}
          <div className={SEG} role="radiogroup" aria-label="Closed jobs">
            {CLOSED_FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={filters.closed === value}
                className={cn(SEG_ITEM, filters.closed === value && SEG_ON)}
                onClick={() => set({ closed: value })}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-[12.5px] text-faint">
            Jobs that left their board. Your status and notes on them are kept.
          </p>
        </FilterPill>

        {/* The prototype's .fcount */}
        <span className="ml-auto text-[13px] whitespace-nowrap text-muted-foreground" aria-live="polite">
          {facets && (
            <span className="tabular-nums">
              {facets.matching} of {facets.all} jobs
            </span>
          )}
          {n > 0 && (
            <>
              {' · '}
              <LinkButton onClick={() => onChange({ ...BLANK, sort: filters.sort })}>Reset all</LinkButton>
            </>
          )}
        </span>
      </div>
    </div>
  )
}

// A multi-select's pill text: one or two names, else how many
function picked<T extends string>(values: T[], names: [T, string][]): string | undefined {
  if (!values.length) return undefined
  if (values.length > 2) return `${values.length} selected`
  return values.map((v) => names.find(([n]) => n === v)?.[1] ?? v).join(', ')
}

const toggled = <T,>(values: T[], value: T): T[] =>
  values.includes(value) ? values.filter((v) => v !== value) : [...values, value]

// Under the filters the model's reading feeds: where the values come from,
// and how much of the feed it has read
function AiNote({ facets }: { facets: Facets | undefined }) {
  return (
    <p className="text-[12.5px] text-faint">
      Read by AI from each posting after a sync. A job not read yet matches none of these.
      {facets?.read !== undefined && ` ${facets.read} read so far.`}
    </p>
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
    // The prototype's .search: flex 1 1 220px, at most 320px
    <input
      type="search"
      value={text}
      onChange={(e) => setText(e.target.value)}
      placeholder="Search title or company"
      aria-label="Search jobs"
      className={cn(INPUT, 'max-w-80 min-w-0 flex-[1_1_220px]')}
    />
  )
}

// The prototype's .qf: dashed while off, filled with the accent while on
function Quick({
  on,
  count,
  tip,
  onClick,
  children,
}: {
  on: boolean
  count: number | undefined
  tip: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={tip}
      onClick={onClick}
      className={cn(
        'rounded-[8px] border px-2.5 py-[5px] text-[13px] whitespace-nowrap',
        on
          ? 'border-primary bg-primary font-semibold text-primary-foreground'
          : 'border-dashed border-faint bg-transparent text-muted-foreground hover:border-solid hover:text-foreground',
      )}
    >
      {/* Turned on, the label gets a ✓ and bold type; that width is kept
          while off too, so the search box beside it doesn't shrink and grow */}
      <StableLabel
        className="gap-0"
        variants={[
          <span key="on" className="font-semibold">
            ✓ {children}
            {count !== undefined && <span className="ml-1 tabular-nums">{count}</span>}
          </span>,
        ]}
      >
        {on && '✓ '}
        {children}
        {count !== undefined && (
          <span className={cn('ml-1 tabular-nums', on ? 'opacity-80' : 'text-faint')}>{count}</span>
        )}
      </StableLabel>
    </button>
  )
}

// The prototype's .fpill and its .pop: a rounded pill showing what is picked,
// accent-tinted while a value is set; the popover ends with Clear and Done
function FilterPill({
  label,
  value,
  separator = ': ',
  onClear,
  children,
}: {
  label: string
  // What is picked, shown on the pill; undefined when the filter is off
  value: string | undefined
  separator?: string
  onClear: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'group inline-flex max-w-[280px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13.5px] whitespace-nowrap',
            value
              ? 'border-primary bg-accent text-primary'
              : 'border-border bg-card text-foreground hover:border-faint',
          )}
        >
          <span className="truncate">
            {label}
            {value && (
              <span className={cn('font-medium', value ? 'text-primary' : 'text-muted-foreground')}>
                {separator}
                {value}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              'size-3 shrink-0 transition-transform group-aria-expanded:rotate-180',
              value ? 'text-primary' : 'text-faint',
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={`${label} filter`}
        className="flex max-h-[min(440px,62vh)] w-[300px] flex-col gap-0 overflow-hidden rounded-lg border bg-card p-0 shadow-[0_12px_32px_rgba(0,0,0,.14)] ring-0"
      >
        {/* Only the options scroll: Clear and Done stay at the bottom, and a
            search box (Company) sticks to the top of this area */}
        <div className="flex min-h-0 flex-1 flex-col gap-[9px] overflow-y-auto overscroll-contain px-3 pt-3 pb-[9px]">
          {children}
        </div>
        <div className="flex shrink-0 items-center justify-between border-t px-3 pt-[9px] pb-3">
          {value ? <LinkButton onClick={onClear}>Clear</LinkButton> : <span />}
          <button type="button" onClick={() => setOpen(false)} className={cn(BTN_SM, BTN_ON)}>
            Done
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Options({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-px" role="group" aria-label={label}>
      {children}
    </div>
  )
}

// The prototype's .opt: a box (or a radio ring), the label, the count on the
// right. An option with nothing to show under the other filters is disabled,
// unless it is the one picked, so it can still be turned off.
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
      disabled={count === 0 && !on}
      className="grid w-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-[9px] rounded-[7px] px-1.5 py-[5px] text-left text-[13.5px] text-foreground enabled:hover:bg-muted disabled:opacity-45"
    >
      <span
        aria-hidden
        className={cn(
          'grid size-4 place-items-center border-[1.5px] text-[11px] leading-none',
          radio ? 'rounded-full' : 'rounded-[4px]',
          !on && 'border-faint',
          on && !radio && 'border-primary bg-primary text-primary-foreground',
          on && radio && 'border-[5px] border-primary bg-card',
        )}
      >
        {on && !radio && '✓'}
      </span>
      <span className="truncate">{children}</span>
      <small className="text-faint tabular-nums">{count}</small>
    </button>
  )
}

// The prototype's .sw: label on the left, a small switch on the right
function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2.5 text-[13.5px] text-foreground">
      {label}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className={cn('relative h-[19px] w-8 shrink-0 rounded-full transition-colors', on ? 'bg-primary' : 'bg-border')}
      >
        <span
          aria-hidden
          className={cn(
            'absolute top-0.5 left-0.5 size-[15px] rounded-full bg-card shadow-[0_1px_2px_rgba(0,0,0,.25)] transition-transform',
            on && 'translate-x-[13px]',
          )}
        />
      </button>
    </label>
  )
}

// The prototype's .linkbtn
function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={LINK_BTN}>
      {children}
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
      {/* Stays put while the list under it scrolls: a strip of the card's
          background, up to the popover’s top edge (-top-3: past the list’s
          padding), that rows slide under */}
      <div className="sticky -top-3 z-10 -mt-3 bg-card pt-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search companies"
          aria-label="Search companies"
          className={cn(INPUT, 'w-full')}
        />
      </div>
      <Options label="Companies">
        {rows.length === 0 ? (
          <p className="px-1.5 py-1.5 text-[12.5px] text-faint">
            {facets ? `No company matches “${q}”.` : 'Loading companies…'}
          </p>
        ) : (
          rows.map((c) => (
            <Option key={c.id} on={filters.company.includes(c.id)} count={c.count} onClick={() => toggle(c.id)}>
              {c.name}
            </Option>
          ))
        )}
      </Options>
    </>
  )
}
