import { readStored, writeStored } from '@/lib/devicePreference'

export type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'atlas-theme'

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark'
}

export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  return isTheme(stored) ? stored : prefersDark ? 'dark' : 'light'
}

/** The page's own background (`--canvas`), for the phone's status bar over the installed app. */
const BAR_COLOUR: Record<Theme, string> = { light: '#f9f9ff', dark: '#0b0d11' }

function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[theme])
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
