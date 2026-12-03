import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, X } from 'lucide-react'
import { Link } from 'react-router'
import { StableLabel } from '@/components/stable-label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { activeCount, BLANK, CLOSED_FILTERS, FEW_APPLICANTS, isWorthApplying, type FeedFilters } from '@/lib/feed-filters'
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
import { BTN_ON, BTN_SM, INPUT, LINK_BTN, MAIN_BLEED_X, MAIN_PAD_X, SELECT } from '@/lib/styles'
import { AGGREGATORS, fetchSources, PROVIDER_NAME, searchWords, sourcesKey } from '@/lib/sources'
import { cn } from '@/lib/utils'

type Props = {
  filters: FeedFilters
  onChange: (next: FeedFilters) => void
  // Undefined while the counts load: the bar works, the numbers wait
  facets: Facets | undefined
  // The filters came back from the last visit (useFeedFilters)
  restored?: boolean
}

// The prototype's sticky filter panel (.fsticky): search and quick filters,
// then a row of filter pills with popovers and "N of M jobs". Quick filters
// set the same state the popovers do, so the two always agree.
export function FilterBar({ filters, onChange, facets, restored }: Props) {
  const set = (patch: Partial<FeedFilters>) => onChange({ ...filters, ...patch })
  // A status with no jobs has no row in the facet: that is 0, not unknown
  const statusCount = (value: string) =>
    facets ? (facets.statuses.find((s) => s.value === value)?.count ?? 0) : undefined
  const n = activeCount(filters)
  // The Company search: above the list, which scrolls on its own
  const [companyQ, setCompanyQ] = useState('')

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
        {filters.source && <SourceChip id={filters.source} onClear={() => set({ source: null })} />}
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
            on={filters.few}
            count={facets?.few}
            tip={`Jobs at most ${FEW_APPLICANTS} people applied to, where the site says how many (Djinni)`}
            onClick={() => set({ few: !filters.few })}
          >
            Few applicants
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
          <option value="new">Newest posted first</option>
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
          <Hint>
            The AI’s latest verdict on how your profile fits the job. A job is assessed only when you press Assess fit
            on its page; “Not assessed” are the rest.
          </Hint>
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
          <AiNote facets={facets}>A “Middle/Senior” posting counts for both levels. </AiNote>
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
          <Hint>
            As the AI read it from the posting; for a job not read yet, from its title and location line.
          </Hint>
        </FilterPill>

        <FilterPill
          label="Location"
          value={
            LOCATIONS.find(([v]) => v === filters.location)?.[1] ??
            (filters.hideSetAside ? undefined : 'incl. set aside')
          }
          onClear={() => set({ location: null, hideSetAside: true })}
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
          <Hint link>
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
          </Hint>
          <Toggle
            label="Hide jobs set aside"
            on={filters.hideSetAside}
            onChange={(hideSetAside) => set({ hideSetAside })}
          />
          <Hint>
            On by default: jobs outside your countries or none of your target roles stay out of the feed. A job you
            marked stays. Picking “Doesn’t fit” above shows those anyway.
          </Hint>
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
          <Hint link>
            “Not below my minimum” hides only jobs whose pay, in your currency at today’s exchange rate, is under the
            minimum of the matched target role in your{' '}
            <Link to="/profile" className="text-primary">
              profile
            </Link>
            . Jobs that don’t say stay.
          </Hint>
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
          <Hint>When the board says the job was posted; for a board that doesn’t, when the radar first saw it.</Hint>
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
          <Hint>
            On by default, so jobs you rejected don’t come back. Picking “Not interested” above shows them anyway.
          </Hint>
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
          top={
            <input
              type="search"
              value={companyQ}
              onChange={(e) => setCompanyQ(e.target.value)}
              placeholder="Search companies"
              aria-label="Search companies"
              className={cn(INPUT, 'w-full')}
            />
          }
        >
          <CompanyOptions q={companyQ} filters={filters} facets={facets} onChange={(company) => set({ company })} />
          <Hint>The employer named in each posting, from every source; pick several to see only theirs.</Hint>
        </FilterPill>

        <FilterPill
          label="Closed jobs"
          value={filters.closed === 'hide' ? undefined : filters.closed === 'only' ? 'only' : 'included'}
          onClear={() => set({ closed: 'hide' })}
        >
          {/* Three ways, not a toggle: with a couple of closed jobs among
              hundreds, "include" alone looked like nothing happened */}
          <Options label="Closed jobs" radio>
            {CLOSED_FILTERS.map(([value, label]) => (
              <Option key={value} radio on={filters.closed === value} count={undefined} onClick={() => set({ closed: value })}>
                {label}
              </Option>
            ))}
          </Options>
          <Hint>
            Jobs that left their board. Your status and notes on them are kept.
          </Hint>
        </FilterPill>

        {/* The prototype's .fcount */}
        <span className="ml-auto text-[13px] whitespace-nowrap text-muted-foreground" aria-live="polite">
          {/* Filters that came back from the last visit: said once, until
              the next change, so a short list isn't a surprise */}
          {restored && <span className="text-warn">Filters from your last visit · </span>}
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

// What a filter means, behind a "?" at the bottom of its popover: there
// when wanted, without a paragraph of grey text in every filter
// What a filter means: the first thing in every popover, a short muted
// line above the options (order-first: written after them in the code, shown
// before). Every filter has one, so none has to be searched for
function Hint({ children }: { link?: boolean; children: ReactNode }) {
  return <p className="order-first border-b pb-2 text-[12.5px] leading-snug text-muted-foreground">{children}</p>
}

// Under the filters the model's reading feeds: where the values come from,
// and how much of the feed it has read
function AiNote({ facets, children }: { facets: Facets | undefined; children?: ReactNode }) {
  return (
    <Hint>
      {children}
      Read by AI from each posting after a sync. A job not read yet matches none of these.
      {facets?.read !== undefined && ` ${facets.read} read so far.`}
    </Hint>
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

// The prototype's .qf: a plain outline while off, filled with the accent
// while on (not dashed: dashed is for a place to drop a file)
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
          : 'border-border bg-card text-muted-foreground hover:border-faint hover:text-foreground',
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
  top,
  children,
}: {
  label: string
  // What is picked, shown on the pill; undefined when the filter is off
  value: string | undefined
  separator?: string
  onClear: () => void
  // Fixed above the scrolling options: a search box
  top?: ReactNode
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
        {/* Only the options scroll: a search box (Company) stays above them,
            Clear and Done below */}
        {top && <div className="shrink-0 border-b px-3 py-2.5">{top}</div>}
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

function Options({ label, radio, children }: { label: string; radio?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-px" role={radio ? 'radiogroup' : 'group'} aria-label={label}>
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
  q,
  filters,
  facets,
  onChange,
}: {
  q: string
  filters: FeedFilters
  facets: Facets | undefined
  onChange: (company: number[]) => void
}) {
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

// The one source the feed shows jobs from (opened from Sources), by the name
// Sources gives it; × shows every source again
function SourceChip({ id, onClear }: { id: number; onClear: () => void }) {
  const sources = useQuery({ queryKey: sourcesKey, queryFn: fetchSources })
  const source = sources.data?.find((s) => s.id === id)
  const name = !source
    ? sources.isPending
      ? 'one source'
      : 'a deleted source'
    : AGGREGATORS.has(source.provider)
      ? `${searchWords(source.boardId)} on ${PROVIDER_NAME[source.provider]}`
      : source.company.name
  return (
    <span className={cn(BTN_SM, BTN_ON, 'inline-flex items-center gap-1.5 pr-1.5')}>
      From {name}
      <button
        type="button"
        className="grid size-5 place-items-center rounded-full hover:bg-black/10"
        onClick={onClear}
        aria-label="Show jobs from every source"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  )
}
