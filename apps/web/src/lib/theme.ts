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
}

function applyTheme(preference: ThemePreference): void {
  const dark = preference === 'dark' || (preference === 'system' && darkQuery.matches)
  document.documentElement.classList.toggle('dark', dark)
}

// While the preference is "system", repaint when the OS theme changes
export function followSystemTheme(): void {
  darkQuery.addEventListener('change', () => {
    if (getThemePreference() === 'system') applyTheme('system')
  })
}
