import type { CSSProperties } from 'react'
import type { FitVerdict } from '@/lib/jobs'

// The card's tint, one colour per verdict across the app: Ready green,
// Stretch amber, Not yet red; not assessed stays a plain card. A stale verdict tints the same: the
// card says it is outdated. The edge carries the colour too: a pale tint
// alone melted into the page. It wins over a new job's green edge; the
// "New in the last sync" pill says that
// Theme colours (index.css), each with a dark-mode value
const READY_EDGE = 'var(--ok-edge)'
const STRETCH_EDGE = 'var(--warn-edge)'
const NOT_YET_EDGE = 'var(--bad-edge)'

export function verdictTone(verdict: FitVerdict | undefined): { className?: string; style?: CSSProperties } {
  if (verdict === 'ready')
    return { style: { background: 'linear-gradient(100deg, var(--ok-bg), var(--card) 55%)', borderColor: READY_EDGE } }
  if (verdict === 'stretch')
    return { style: { background: 'linear-gradient(100deg, var(--warn-bg), var(--card) 45%)', borderColor: STRETCH_EDGE } }
  if (verdict === 'not_yet')
    return { style: { background: 'linear-gradient(100deg, var(--bad-bg), var(--card) 45%)', borderColor: NOT_YET_EDGE } }
  return {}
}
