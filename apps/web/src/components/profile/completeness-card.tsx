import type { Completeness } from '@/lib/profile'
import { CARD } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The bar's colour goes with how far along it is: red, orange, amber,
// green; deep, saturated tones, not the bright defaults
function barColor(percent: number): string {
  if (percent < 40) return 'bg-[oklch(0.52_0.17_27)]'
  if (percent < 60) return 'bg-[oklch(0.6_0.15_48)]'
  if (percent < 85) return 'bg-[oklch(0.66_0.13_75)]'
  return 'bg-[oklch(0.52_0.1_155)]'
}

// How complete the profile is, and what is left. Gone at 100%: the header
// still says so
export function CompletenessCard({ value }: { value: Completeness }) {
  if (!value.missing.length) return null
  return (
    <section aria-label="Profile completeness" className={cn(CARD, 'gap-2.5')}>
      <div className="flex items-center gap-3">
        <h2 className="text-[17px]">Profile {value.percent}% complete</h2>
        <div
          role="progressbar"
          aria-valuenow={value.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Profile completeness"
          className="h-2 max-w-[340px] flex-1 overflow-hidden rounded-full bg-muted"
        >
          <i className={cn('block h-full rounded-full transition-[width,background-color]', barColor(value.percent))} style={{ width: `${value.percent}%` }} />
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground">
        The fit and the AI read only this page. Still missing: {value.missing.join(', ')}.
      </p>
    </section>
  )
}
