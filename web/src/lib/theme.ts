import { readStored, writeStored } from '@/lib/devicePreference'

export type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'atlas-theme'

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark'
}

export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  return isTheme(stored) ? stored : prefersDark ? 'dark' : 'light'
}

function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

function prefersDarkScheme(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function currentTheme(): Theme {
  return resolveTheme(readStored(THEME_STORAGE_KEY), prefersDarkScheme())
}

export function setTheme(theme: Theme): void {
  applyTheme(theme)
  writeStored(THEME_STORAGE_KEY, theme)
}
