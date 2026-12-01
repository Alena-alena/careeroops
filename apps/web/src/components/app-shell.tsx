import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Outlet, useLocation, useNavigationType } from 'react-router'
import { AppSidebar } from '@/components/app-sidebar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { MAIN_PAD_X } from '@/lib/styles'
import { cn } from '@/lib/utils'

// Same pattern as the theme: no key means the default, expanded
const SIDEBAR_KEY = 'sidebar-collapsed'

// The prototype's .side is 200px open and a 60px rail collapsed
const SIDEBAR_SIZE = { '--sidebar-width': '200px', '--sidebar-width-icon': '60px' } as CSSProperties

// At 760px and below the prototype moves the menu to a bar on top and drops the
// rail: the bar always shows the labels. The same query is the `narrow:` variant
// in index.css; keep them identical
const narrowQuery = window.matchMedia('(max-width: 760px)')

function subscribeNarrow(onChange: () => void): () => void {
  narrowQuery.addEventListener('change', onChange)
  return () => narrowQuery.removeEventListener('change', onChange)
}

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
  const narrow = useSyncExternalStore(subscribeNarrow, () => narrowQuery.matches)
  useScrollToTop()

  function changeOpen(next: boolean) {
    // The top bar has nothing to collapse; Cmd/Ctrl+B there would only flip a
    // choice you cannot see until the window is wide again
    if (narrow) return
    setOpen(next)
    rememberSidebar(next)
  }

  return (
    // Controlled: the provider calls changeOpen from the Collapse button and Cmd/Ctrl+B
    <SidebarProvider
      open={open || narrow}
      onOpenChange={changeOpen}
      style={SIDEBAR_SIZE}
      className="narrow:flex-col"
    >
      <AppSidebar />
      {/* min-w-0: a flex child is at least as wide as its content by default, so
          a wide table would stretch the page instead of scrolling in its own box.
          The prototype's .main: 28px above and below, 16 to 36px at the sides */}
      <SidebarInset className={cn('min-w-0 py-7', MAIN_PAD_X)}>
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  )
}

// A new page opens at its top, not at the scroll of the one before (the
// window scrolls, not the page, so the browser keeps it). Only a change of
// path: the feed's filters change the query and stay where they are. Back
// and forward (POP) are left to the browser, which returns to where I was.
function useScrollToTop() {
  const { pathname, hash } = useLocation()
  const navigation = useNavigationType()
  useLayoutEffect(() => {
    // A link to a part of the page (#fit-title) is scrolled there by it
    if (navigation !== 'POP' && !hash) window.scrollTo(0, 0)
    // Only on a new path: the navigation type alone is no reason to scroll
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
}
