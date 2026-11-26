import { Outlet } from 'react-router'
import { AppSidebar } from '@/components/app-sidebar'
import { ThemeMenu } from '@/components/theme-menu'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

// SidebarProvider writes this cookie on every toggle but only a server could read
// it back; in a Vite app we read it ourselves so the choice survives a reload
function sidebarWasOpen(): boolean {
  return !document.cookie.split('; ').includes('sidebar_state=false')
}

export function AppShell() {
  return (
    <SidebarProvider defaultOpen={sidebarWasOpen()}>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          {/* Only phones need it: on desktop the toggle is at the bottom of the sidebar */}
          <SidebarTrigger className="md:hidden" />
          <div className="ml-auto">
            <ThemeMenu />
          </div>
        </header>
        <div className="flex-1 p-6">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
