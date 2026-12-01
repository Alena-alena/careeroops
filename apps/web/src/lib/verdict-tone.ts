import type { CSSProperties } from 'react'
import type { FitVerdict } from '@/lib/jobs'

// The prototype's card tint: Ready stands out, Stretch is warm, Not yet
// recedes like a job a rule set aside. A stale verdict tints the same: the
// card says it is outdated. The edge carries the colour too: a pale tint
// alone melted into the page. It wins over a new job's green edge; the
// "New in the last sync" pill says that
const READY_EDGE = 'oklch(0.68 0.15 150)' // a clear green, brighter than the --ok text
const STRETCH_EDGE = 'oklch(0.74 0.16 58)' // orange, apart from the amber text

export function verdictTone(verdict: FitVerdict | undefined): { className?: string; style?: CSSProperties } {
  if (verdict === 'ready')
    return { style: { background: 'linear-gradient(100deg, var(--ok-bg), var(--card) 55%)', borderColor: READY_EDGE } }
  if (verdict === 'stretch')
    return { style: { background: 'linear-gradient(100deg, var(--warn-bg), var(--card) 45%)', borderColor: STRETCH_EDGE } }
  if (verdict === 'not_yet') return { className: 'low' }
  return {}
}
