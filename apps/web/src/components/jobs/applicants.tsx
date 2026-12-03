import { Users } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { FEW_APPLICANTS } from '@/lib/feed-filters'
import { cn } from '@/lib/utils'

// How many people applied, where the site says (Djinni): few is a better
// chance, so it is green; a crowded job is amber
export function Applicants({ count, className }: { count: number | null | undefined; className?: string }) {
  if (count === null || count === undefined) return null
  const tone = count <= FEW_APPLICANTS ? 'text-ok' : count > CROWDED ? 'text-warn' : 'text-muted-foreground'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={cn('inline-flex items-center gap-1 whitespace-nowrap', tone, className)}>
          <Users className="size-3.5" aria-hidden />
          {count} applied
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[280px]">
        {count} {count === 1 ? 'person has' : 'people have'} applied on Djinni, as of the last sync.{' '}
        {count <= FEW_APPLICANTS
          ? 'Few: a good chance to be read.'
          : count > CROWDED
            ? 'Crowded: many applications to get through.'
            : 'A usual number there.'}
      </TooltipContent>
    </Tooltip>
  )
}

// Over this many applicants, a job is crowded
const CROWDED = 150
