// "system" is not stored: an absent key means "follow the OS",
// which is also what the pre-paint script in index.html assumes
export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'theme'
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

export function getThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage blocked: fall through to the system theme
  }
  return 'system'
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // Private mode or blocked storage: the theme still applies for this visit
  }
  applyTheme(preference)
  listeners.forEach((notify) => notify())
}

function applyTheme(preference: ThemePreference): void {
  const dark = preference === 'dark' || (preference === 'system' && darkQuery.matches)
  document.documentElement.classList.toggle('dark', dark)
}

// Components that show the choice subscribe here (useSyncExternalStore),
// so they update when this tab or another one changes it
const listeners = new Set<() => void>()

export function subscribeThemePreference(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

// Repaint when the OS theme changes (matters only for "system") and when
// another tab changes the choice: the storage event fires only in other tabs
export function followSystemTheme(): void {
  darkQuery.addEventListener('change', () => applyTheme(getThemePreference()))
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return
    applyTheme(getThemePreference())
    listeners.forEach((notify) => notify())
  })
}
