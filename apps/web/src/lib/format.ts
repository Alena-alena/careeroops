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
