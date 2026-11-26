import { useState } from 'react'
import { Outlet } from 'react-router'
import { AppSidebar } from '@/components/app-sidebar'
import { ThemeMenu } from '@/components/theme-menu'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'

// Same pattern as the theme: no key means the default, expanded
const SIDEBAR_KEY = 'sidebar-collapsed'

function sidebarWasOpen(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== 'true'
  } catch {
    return true
  }
}

function rememberSidebar(open: boolean): void {
  try {
    if (open) localStorage.removeItem(SIDEBAR_KEY)
    else localStorage.setItem(SIDEBAR_KEY, 'true')
  } catch {
    // Storage blocked: the choice lasts until reload
  }
}

export function AppShell() {
  const [open, setOpen] = useState(sidebarWasOpen)

  function changeOpen(next: boolean) {
    setOpen(next)
    rememberSidebar(next)
  }

  return (
    // Controlled: the provider calls changeOpen from the Collapse button and Cmd/Ctrl+B
    <SidebarProvider open={open} onOpenChange={changeOpen}>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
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
