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

// "today", "yesterday", "5 days ago", then a date: how the prototype says
// when a job was posted
export function daysAgo(iso: string, now = Date.now()): string {
  const days = Math.floor((now - new Date(iso).getTime()) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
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
