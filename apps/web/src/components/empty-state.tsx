import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// A section with nothing in it yet: an icon, what is missing and why, and
// the one thing to do about it. Roomy and centred, so an empty section reads
// as a state of its own, not as a section that failed to load. `ai`: the
// AI's violet, for a section the AI fills.
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  ai,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
  action?: ReactNode
  ai?: boolean
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[10px] border border-dashed px-6 py-7 text-center">
      <span
        className={cn(
          'mb-1 grid size-10 place-items-center rounded-full',
          ai ? 'bg-ai-bg text-ai' : 'bg-muted text-muted-foreground',
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <b className="font-heading text-[15px] font-semibold">{title}</b>
      <p className="max-w-[52ch] text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-1.5">{action}</div>}
    </div>
  )
}
