import type { ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// A "?" next to a heading: the explanation on hover or focus, so the section
// itself shows only what you work with
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* The icon is 16px; the ::before makes the target 24px without
            moving anything around it */}
        <button
          type="button"
          aria-label={label}
          className="relative text-faint before:absolute before:-inset-1 before:content-[''] hover:text-foreground"
        >
          <CircleHelp className="size-4" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-80">{children}</TooltipContent>
    </Tooltip>
  )
}
