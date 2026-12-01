import { useQuery } from '@tanstack/react-query'
import { NavLink, useMatch } from 'react-router'
import { Building2, ChartLine, CircleUser, PanelLeftClose, PanelLeftOpen, Radar, type LucideIcon } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { HealthStatus } from '@/components/health-status'
import { RadarProgress } from '@/components/radar-progress'
import { ThemeMenu } from '@/components/theme-menu'
import { fetchRadarLatest, radarKey, radarProblem } from '@/lib/radar'
import { fetchSources, sourcesKey } from '@/lib/sources'
import { ICON_STROKE, SIDE_FOOT_ROW, SIDE_ROW } from '@/lib/styles'
import { cn } from '@/lib/utils'

// .nav: rows 2px apart, in the top bar they wrap in a row. On the rail they
// stay left-aligned: 12px in, a 35px button is centred on the 60px rail by
// itself. Centring them instead moved every icon to the middle of the still
// wide sidebar the moment it began to close, and back as it shrank: a jump
const MENU = 'gap-0.5 narrow:flex-row narrow:flex-wrap'

const NAV = [
  { to: '/feed', label: 'Feed', icon: Radar },
  { to: '/sources', label: 'Sources', icon: Building2 },
  { to: '/profile', label: 'Profile', icon: CircleUser },
  { to: '/quality', label: 'AI quality', icon: ChartLine },
]

export function AppSidebar() {
  const problem = useRadarProblem()
  return (
    // collapsible="icon": collapsed, the sidebar keeps a rail of icons instead of hiding
    // The prototype's .side: 22px 12px 14px around, 20px between the name, the menu
    // and the foot; the rail keeps 8px at the sides. At 760px and below it is a
    // bar on top: 14px 16px, 10px apart, the menu in a row and no foot
    <Sidebar
      collapsible="icon"
      className="narrow:static narrow:h-auto narrow:w-full narrow:border-r-0! narrow:border-b"
    >
      <SidebarHeader className="gap-0 px-3 pt-[22px] pb-0 narrow:px-4 narrow:pt-3.5">
        {/* .brand: padding 0 10px. Two spellings that fade into each other:
            the full name open, the initials collapsed, centred on the 60px
            rail (30px in, less the header's 12px), so neither one jumps */}
        <div className="relative flex items-center px-2.5 font-heading text-xl leading-normal font-bold whitespace-nowrap">
          {/* Faded out, the full name still sticks out past the rail over the
              page: it must not catch clicks there (it covered Back to feed) */}
          <span className="transition-opacity duration-200 group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:select-none">
            Career<span className="text-primary">Oops</span>
          </span>
          <span
            aria-hidden
            className="pointer-events-none absolute left-[18px] -translate-x-1/2 opacity-0 transition-opacity duration-200 group-data-[collapsible=icon]:opacity-100 narrow:hidden"
          >
            C<span className="text-primary">O</span>
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent className="px-3 pt-5 narrow:px-4 narrow:pt-2.5 narrow:pb-3.5">
        <nav aria-label="Main">
          <SidebarMenu className={MENU}>
            {NAV.map((item) => (
              <NavItem key={item.to} {...item} mark={item.to === '/sources' || item.to === '/feed' ? problem : null} />
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-0 px-3 pt-5 pb-3.5 narrow:hidden">
        <SidebarMenu className={MENU}>
          <RadarProgress />
          <HealthStatus />
          <ThemeMenu />
          <CollapseButton />
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

// As in the prototype: the toggle sits at the bottom of the sidebar
function CollapseButton() {
  const { open, toggleSidebar } = useSidebar()

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={toggleSidebar}
        aria-expanded={open}
        tooltip="Expand the menu"
        className={SIDE_FOOT_ROW}
      >
        {open ? (
          <PanelLeftClose strokeWidth={ICON_STROKE} />
        ) : (
          <PanelLeftOpen strokeWidth={ICON_STROKE} />
        )}
        <span>Collapse</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

// A failed radar run, seen from every page: a dot on Feed, where its jobs
// are missing, and on Sources, where it is fixed. The same test as the
// banner on both pages
function useRadarProblem() {
  const latest = useQuery({ queryKey: radarKey, queryFn: fetchRadarLatest, refetchInterval: 60_000 })
  const sources = useQuery({ queryKey: sourcesKey, queryFn: fetchSources })
  return radarProblem(latest.data?.run, sources.data)
}

type Mark = ReturnType<typeof radarProblem>

function NavItem({ to, label, icon: Icon, mark }: { to: string; label: string; icon: LucideIcon; mark?: Mark }) {
  // end: false keeps the item active on nested pages, e.g. /feed/123
  const active = useMatch({ path: to, end: false }) !== null

  return (
    <SidebarMenuItem>
      {/* asChild: the button's styles go onto the NavLink, so it stays a real <a> */}
      {/* The prototype's .nav a: muted until hovered (surface-2) or current
          (soft accent, accent text, bold) */}
      <SidebarMenuButton
        asChild
        isActive={active}
        tooltip={label}
        className={cn(
          SIDE_ROW,
          'text-muted-foreground no-underline hover:bg-muted hover:text-foreground data-active:font-semibold data-active:text-primary data-active:hover:bg-sidebar-accent data-active:hover:text-primary',
        )}
      >
        <NavLink to={to} className="relative">
          <Icon strokeWidth={ICON_STROKE} />
          <span>{label}</span>
          {mark && (
            <span
              title={mark === 'failed' ? 'The last radar run failed' : 'Some sources failed to sync'}
              className={cn(
                'absolute top-1.5 left-[22px] size-2 rounded-full ring-2 ring-sidebar',
                mark === 'failed' ? 'bg-bad' : 'bg-warn',
              )}
            >
              <span className="sr-only">{mark === 'failed' ? ' (the last radar run failed)' : ' (some sources failed to sync)'}</span>
            </span>
          )}
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
