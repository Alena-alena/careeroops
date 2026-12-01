import type { JobDetail } from '@/lib/jobs'
// A link from a job board goes into href only if it is http(s): a board
// could send javascript:… and a click would run it on our page
export function safeUrl(url: string): string | null {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

const DAY = 86_400_000
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// "today", "yesterday", "5 days ago", "3 weeks ago", "2 months ago": one
// way to say when a job was posted, whatever its age (a list mixing "11
// days ago" with "1 Nov" read as two kinds of date). The date itself is
// in the element's title where it is shown
export function daysAgo(iso: string, now = Date.now()): string {
  const days = Math.floor((now - new Date(iso).getTime()) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  if (days < 365) return `${Math.floor(days / 30)} months ago`
  return formatDate(iso, now)
}

export function formatDate(iso: string, now = Date.now()): string {
  const date = new Date(iso)
  return date.getFullYear() === new Date(now).getFullYear() ? dayMonth.format(date) : dayMonthYear.format(date)
}

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

// When a sync ran: "today 07:00", "yesterday 07:00", "24 Nov 07:00"
export function syncedAt(iso: string): string {
  const day = daysAgo(iso)
  return `${day === 'today' || day === 'yesterday' ? day : formatDate(iso)} ${time.format(new Date(iso))}`
}

// When the schedule runs next: "today 07:00", "tomorrow 07:00", "1 Dec 07:00"
export function nextRunAt(iso: string, now = Date.now()): string {
  const at = new Date(iso)
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(at) - start(new Date(now))) / DAY)
  const day = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : formatDate(iso, now)
  return `${day} ${time.format(at)}`
}

// How long a run took: "under 1 s", "48 s", "2 min 9 s"
export function duration(fromIso: string, toIso: string): string {
  const s = Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 1000)
  if (s < 1) return 'under 1 s'
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}

// An aggregator lists every country a remote job allows ("Remote ·
// Afghanistan, Albania, … 151 of them"). The first few, in A to Z order, say
// nothing, so a long list shows as a count; the job page has all of them.
export function shortLocation(raw: string | null): string | null {
  if (!raw) return raw
  const [mode, list] = raw.split(' · ')
  const places = list?.split(', ') ?? []
  return places.length <= 4 ? raw : `${mode} · ${places.length} countries`
}

// Where the job can be done from, from the AI's reading when there is one,
// else from the board's location line: "remote, EU", "remote, worldwide",
// "remote, 107 countries", "Kraków"
export function workScope(job: { locationRaw: string | null; reading?: JobDetail['reading'] }): string | null {
  const r = job.reading?.data
  const [mode, list] = (job.locationRaw ?? '').split(' · ')
  const listed = list ? list.split(', ') : []
  const remote = r ? r.work_mode === 'remote' : /^remote/i.test(mode)
  const countries = r?.allowed_countries.length ? r.allowed_countries : listed
  const where = r?.allowed_regions.length
    ? r.allowed_regions.join(', ')
    : countries.some((c) => /worldwide|anywhere/i.test(c))
      ? 'worldwide'
      : countries.length > 3
        ? `${countries.length} countries`
        : countries.length
          ? countries.join(', ')
          : remote
            ? null
            : mode || null
  return [remote ? 'remote' : r && r.work_mode !== 'unstated' ? r.work_mode : null, where].filter(Boolean).join(', ') || null
}

const PER = { year: 'a year', month: 'a month', day: 'a day', hour: 'an hour' } as const

// A number in a currency, short: "€70k", "PLN 15,000", "$45". An unknown
// code (Intl refuses it) is written after the number
function money(n: number, currency: string, compact: boolean): string {
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 0,
    }).format(n)
  } catch {
    return `${Math.round(n).toLocaleString('en-GB')} ${currency}`
  }
}

// A range as the posting writes it: "€35–45 an hour", "from PLN 15,000 a
// month", "up to $120k a year". Compact from 10,000 up, where "k" reads
// better than the digits.
export function formatRange(
  min: number | null,
  max: number | null,
  currency: string,
  period: keyof typeof PER,
): string {
  const top = max ?? min ?? 0
  const compact = top >= 10_000
  const f = (n: number) => money(n, currency, compact)
  const range =
    min !== null && max !== null && min !== max
      ? `${f(min)}–${f(max).replace(/^[^\d]+/, '')}`
      : min !== null && max === null
        ? `from ${f(min)}`
        : min === null && max !== null
          ? `up to ${f(max)}`
          : f(top)
  return `${range} ${PER[period]}`
}
