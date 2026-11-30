import type { CSSProperties } from 'react'
import type { FitVerdict } from '@/lib/jobs'

// The prototype's card tint: Ready stands out, Stretch is warm, Not yet
// recedes like a job a rule set aside. A stale verdict tints the same: the
// card says it is outdated
export function verdictTone(verdict: FitVerdict | undefined): { className?: string; style?: CSSProperties } {
  if (verdict === 'ready') return { style: { background: 'linear-gradient(100deg, var(--ok-bg), var(--card) 55%)' } }
  if (verdict === 'stretch') return { style: { background: 'linear-gradient(100deg, var(--warn-bg), var(--card) 45%)' } }
  if (verdict === 'not_yet') return { className: 'low' }
  return {}
}
