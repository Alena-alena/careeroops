import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The one look of "nothing here yet", everywhere: a quiet grey panel (never
// a dashed edge, which reads as a place to drop a file), an icon in a
// circle, what is missing, why, and the one way out. Inside a card it is
// the card's content; on its own on a page it goes inside a CARD.
// `ai`: the icon in the AI's violet, for a section the AI fills.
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
    <div className="flex flex-col items-center gap-2 rounded-[10px] bg-muted px-5 py-9 text-center">
      <span className={cn('grid size-11 place-items-center rounded-full bg-card', ai ? 'text-ai' : 'text-primary')}>
        <Icon className="size-5" aria-hidden />
      </span>
      <b className="font-heading text-base">{title}</b>
      <p className="max-w-[52ch] text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
