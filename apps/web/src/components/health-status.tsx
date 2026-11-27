import { useQuery } from '@tanstack/react-query'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { fetchHealth } from '@/lib/health'
import { SIDE_FOOT_ROW } from '@/lib/styles'
import { cn } from '@/lib/utils'

const DOT = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', pending: 'bg-faint' }

export function HealthStatus() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    // Poll while the tab is open; a failed check shows at once instead of retrying 3 times
    refetchInterval: 30_000,
    retry: false,
    // By default queries pause when the browser is offline, but the API may be on
    // localhost, and for a status a failed request is the honest answer anyway
    networkMode: 'always',
  })

  const [tone, text] = isPending
    ? (['pending', 'Checking…'] as const)
    : isError
      ? (['bad', 'API unreachable'] as const)
      : data.db === 'ok'
        ? (['ok', 'API ok · DB ok'] as const)
        : (['warn', 'API ok · DB down'] as const)

  return (
    <SidebarMenuItem>
      {/* A click checks again right away (or joins the check already running);
          collapsed, the tooltip carries the text */}
      <SidebarMenuButton
        onClick={() => refetch({ cancelRefetch: false })}
        tooltip={text}
        aria-label={`${text}. Check again`}
        className={SIDE_FOOT_ROW}
      >
        {/* The dot sits in the icon slot, so it stays centered in the collapsed rail */}
        <span className="flex size-[17px] shrink-0 items-center justify-center">
          <span className={cn('size-2 rounded-full', DOT[tone])} />
        </span>
        <span role="status">{text}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
