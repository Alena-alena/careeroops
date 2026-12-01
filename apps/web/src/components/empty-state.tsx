import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The one look of "nothing here yet", everywhere: no panel of its own (a
// grey box sat badly on the AI cards' violet gradient) and never a dashed
// edge (that reads as a place to drop a file). Just an icon in a circle,
// what is missing, why, and the one way out, centred with room around it.
// Inside a card it is the card's content; alone on a page it goes in a CARD.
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
    <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
      <span className={cn('grid size-11 place-items-center rounded-full', ai ? 'bg-ai-bg text-ai' : 'bg-muted text-primary')}>
        <Icon className="size-5" aria-hidden />
      </span>
      <b className="font-heading text-base">{title}</b>
      <p className="max-w-[52ch] text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
