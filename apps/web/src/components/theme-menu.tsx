import { useRef, useSyncExternalStore } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import {
  getThemePreference,
  setThemePreference,
  subscribeThemePreference,
  type ThemePreference,
} from '@/lib/theme'
import { ICON_STROKE, SIDE_FOOT_ROW } from '@/lib/styles'

const OPTIONS = {
  light: { label: 'Light', icon: Sun },
  dark: { label: 'Dark', icon: Moon },
  system: { label: 'System', icon: Monitor },
} satisfies Record<ThemePreference, unknown>

// Menu order is the order of the keys above
const ORDER = Object.keys(OPTIONS) as ThemePreference[]

export function ThemeMenu() {
  // The choice lives in localStorage, outside React: subscribing keeps the label
  // right when another tab changes it
  const preference = useSyncExternalStore(subscribeThemePreference, getThemePreference)

  const pickedByPointer = useRef(false)

  const current = OPTIONS[preference]
  const label = `Theme: ${current.label}`

  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton tooltip={label} className={SIDE_FOOT_ROW}>
            <current.icon strokeWidth={ICON_STROKE} />
            <span>{label}</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        {/* Opens to the right of the sidebar, so it never covers the menu.
            On close Radix refocuses the trigger, and focus opens its tooltip:
            right for the keyboard, but after a mouse pick the tooltip would stay up */}
        <DropdownMenuContent
          side="right"
          align="end"
          onPointerDownCapture={() => (pickedByPointer.current = true)}
          onKeyDownCapture={() => (pickedByPointer.current = false)}
          onCloseAutoFocus={(event) => {
            if (pickedByPointer.current) event.preventDefault()
            pickedByPointer.current = false
          }}
        >
          <DropdownMenuRadioGroup
            value={preference}
            onValueChange={(value) => setThemePreference(value as ThemePreference)}
          >
            {ORDER.map((value) => {
              const { label, icon: Icon } = OPTIONS[value]
              return (
                <DropdownMenuRadioItem key={value} value={value}>
                  <Icon />
                  {label}
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}
