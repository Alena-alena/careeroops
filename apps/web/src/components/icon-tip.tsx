import type { ReactElement } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// Every icon button says what it does on hover and focus, the same way
// everywhere (not the browser's slow `title`). The child is the button itself.
// Not for a Switch: the tooltip would overwrite its data-state, which is
// what draws it on or off
export function IconTip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
