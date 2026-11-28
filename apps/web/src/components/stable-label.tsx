import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// A label that changes ("Sync" → a spinner and "Syncing…", "Check" → a
// spinner and "Check") without changing the width of its button. Every
// variant sits, hidden, in the same grid cell as the one shown, so the box is
// as wide as the widest of them from the start and nothing next to it (an
// input that takes the rest of the row, the next button) moves.
//
// `variants` lists every state the label can be in, the shown one included;
// a variant is laid out like a button's content: a spinner, then the text.
export function StableLabel({
  children,
  variants,
  className,
}: {
  children: ReactNode
  variants: ReactNode[]
  className?: string
}) {
  const cell = cn('col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5', className)
  return (
    <span className="inline-grid">
      {variants.map((variant, i) => (
        <span key={i} aria-hidden className={cn(cell, 'invisible')}>
          {variant}
        </span>
      ))}
      <span className={cell}>{children}</span>
    </span>
  )
}
