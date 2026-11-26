import { NavLink, useMatch } from 'react-router'
import {
  Building2,
  ChartLine,
  CircleUser,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  type LucideIcon,
} from 'lucide-react'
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

const NAV = [
  { to: '/feed', label: 'Feed', icon: Radar },
  { to: '/sources', label: 'Sources', icon: Building2 },
  { to: '/profile', label: 'Profile', icon: CircleUser },
  { to: '/quality', label: 'AI quality', icon: ChartLine },
]

export function AppSidebar() {
  return (
    // collapsible="icon": collapsed, the sidebar keeps a rail of icons instead of hiding
    <Sidebar collapsible="icon">
      <SidebarHeader>
        {/* Collapsed, the rail is only 2rem inside: drop the padding and center the initials */}
        <div className="flex h-8 items-center px-2 font-heading text-xl font-bold group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          {/* Two spellings: the full name open, the initials when collapsed */}
          <span className="group-data-[collapsible=icon]:hidden">
            Career<span className="text-primary">Oops</span>
          </span>
          <span className="hidden group-data-[collapsible=icon]:inline">
            C<span className="text-primary">O</span>
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main">
          <SidebarMenu className="p-2">
            {NAV.map((item) => (
              <NavItem key={item.to} {...item} />
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <CollapseButton />
      </SidebarFooter>
    </Sidebar>
  )
}

// As in the prototype: the toggle sits at the bottom of the sidebar. On a phone
// the sidebar is a sheet instead, opened from the header, so it is hidden there
function CollapseButton() {
  const { open, isMobile, toggleSidebar } = useSidebar()
  if (isMobile) return null

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          onClick={toggleSidebar}
          aria-expanded={open}
          tooltip="Expand the menu"
          className="text-muted-foreground"
        >
          {open ? <PanelLeftClose /> : <PanelLeftOpen />}
          <span>Collapse</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function NavItem({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  // end: false keeps the item active on nested pages, e.g. /feed/123
  const active = useMatch({ path: to, end: false }) !== null
  const { isMobile, setOpenMobile } = useSidebar()

  return (
    <SidebarMenuItem>
      {/* asChild: the button's styles go onto the NavLink, so it stays a real <a> */}
      <SidebarMenuButton asChild isActive={active} tooltip={label}>
        {/* On a phone the menu is a sheet over the page: close it once a page is picked */}
        <NavLink to={to} onClick={() => isMobile && setOpenMobile(false)}>
          <Icon />
          <span>{label}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
