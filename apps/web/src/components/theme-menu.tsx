import { useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { getThemePreference, setThemePreference, type ThemePreference } from '@/lib/theme'

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const

export function ThemeMenu() {
  const [preference, setPreference] = useState<ThemePreference>(getThemePreference)

  function choose(value: string) {
    const next = value as ThemePreference
    setThemePreference(next)
    setPreference(next)
  }

  const current = OPTIONS.find((o) => o.value === preference) ?? OPTIONS[2]
  const label = `Theme: ${current.label}`

  return (
    <SidebarMenuItem>
      {/* Re-read on open: another tab may have changed the choice since this one rendered */}
      <DropdownMenu onOpenChange={(open) => open && setPreference(getThemePreference())}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton tooltip={label} className="text-muted-foreground">
            <current.icon />
            <span>{label}</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        {/* Opens to the right of the sidebar, so it never covers the menu */}
        <DropdownMenuContent side="right" align="end">
          <DropdownMenuRadioGroup value={preference} onValueChange={choose}>
            {OPTIONS.map(({ value, label, icon: Icon }) => (
              <DropdownMenuRadioItem key={value} value={value}>
                <Icon />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}
