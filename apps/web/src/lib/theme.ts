// "system" is not stored: an absent key means "follow the OS",
// which is also what the pre-paint script in index.html assumes
export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'theme'
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function readStored(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage blocked: fall through to the system theme
  }
  return 'system'
}

// The choice in memory is the source of truth for this tab, so it still holds
// for the visit when storage is blocked and nothing can be saved
let current = readStored()

// Components that show the choice subscribe here (useSyncExternalStore),
// so they update when this tab or another one changes it
const listeners = new Set<() => void>()

export function getThemePreference(): ThemePreference {
  return current
}

export function subscribeThemePreference(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // Private mode or blocked storage: the theme still applies for this visit
  }
  update(preference)
}

function update(preference: ThemePreference): void {
  current = preference
  applyTheme()
  listeners.forEach((notify) => notify())
}

function applyTheme(): void {
  const dark = current === 'dark' || (current === 'system' && darkQuery.matches)
  document.documentElement.classList.toggle('dark', dark)
}

// Repaint when the OS theme changes (matters only for "system") and when
// another tab changes the choice: the storage event fires only in other tabs
export function followSystemTheme(): void {
  darkQuery.addEventListener('change', applyTheme)
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) update(readStored())
  })
}
