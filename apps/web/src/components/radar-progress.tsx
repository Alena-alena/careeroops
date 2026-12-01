import { Loader2 } from 'lucide-react'
import { Link } from 'react-router'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { useRadar } from '@/hooks/use-radar'
import { SIDE_FOOT_ROW } from '@/lib/styles'
import { cn } from '@/lib/utils'

// The radar running in the background, on every page: how far it is
// ("Radar · 149 of 171") with a bar, in the sidebar's foot, gone when it
// ends. Collapsed to the rail, the spinner stays and the tooltip says it.
// A click opens Sources, where each row shows its result as it lands.
export function RadarProgress() {
  const { latest, running } = useRadar()
  const run = latest?.run
  if (!running || !run) return null
  const total = run.sourcesTotal
  const done = Math.min(run.sourcesDone, total)
  const text = total ? `Radar · ${done} of ${total} sources` : 'Radar is starting…'
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={text} className={cn(SIDE_FOOT_ROW, 'h-auto! flex-col items-stretch gap-1')}>
        <Link to="/sources" aria-label={`${text}. Open Sources`} className="no-underline">
          <span className="flex items-center gap-2.5">
            <Loader2 className="shrink-0 animate-spin text-primary" aria-hidden />
            <span role="status" className="text-foreground">
              {text}
            </span>
          </span>
          {total > 0 && (
            <span
              aria-hidden
              className="ml-[27px] h-1 overflow-hidden rounded-full bg-border group-data-[collapsible=icon]:hidden"
            >
              <span
                className="block h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${Math.round((done / total) * 100)}%` }}
              />
            </span>
          )}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
