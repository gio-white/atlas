/**
 * The focus space: one full-screen place with a few calm tools. Each tool is a mode; the shell
 * (`web/src/pages/FocusPage.tsx`) is shared. Nothing here is stored on the server: the last mode
 * you used stays on this device.
 */

export type FocusModeId = 'clock' | 'timer' | 'music' | 'image'

export type FocusMode = {
  id: FocusModeId
  label: string
  /** False while the mode is not built yet: the switcher shows it as "Coming soon". */
  ready: boolean
}

export const FOCUS_MODES: readonly FocusMode[] = [
  { id: 'clock', label: 'Clock', ready: true },
  { id: 'timer', label: 'Timer', ready: false },
  { id: 'music', label: 'Music', ready: false },
  { id: 'image', label: 'Image', ready: false },
]

export const FOCUS_PATH = '/focus'
export const FOCUS_MODE_STORAGE_KEY = 'atlas-focus-mode'
/** How long the controls stay on screen after you last moved, tapped, or pressed a key. */
export const CONTROLS_HIDE_MS = 3000

export function isReadyMode(value: string | null): value is FocusModeId {
  return FOCUS_MODES.some((mode) => mode.ready && mode.id === value)
}

/** The mode to open: the one in the address, else the last one used, else Clock. */
export function resolveFocusMode(fromAddress: string | null, stored: string | null): FocusModeId {
  if (isReadyMode(fromAddress)) return fromAddress
  if (isReadyMode(stored)) return stored
  return 'clock'
}

export function readStoredFocusMode(): string | null {
  try {
    return localStorage.getItem(FOCUS_MODE_STORAGE_KEY)
  } catch {
    return null
  }
}

export function persistFocusMode(mode: FocusModeId): void {
  try {
    localStorage.setItem(FOCUS_MODE_STORAGE_KEY, mode)
  } catch {
    // private mode / disabled storage
  }
}

export type ClockFace = {
  /** Hours and minutes, as this device writes them ("09:41" or "9:41"). */
  time: string
  /** "AM" / "PM" where this device uses a 12-hour clock, else null. */
  period: string | null
  /** "Sunday, 6 December". */
  date: string
}

export function clockFace(now: Date, locale?: string): ClockFace {
  const parts = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
  }).formatToParts(now)
  const time = parts
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim()
  const period = parts.find((part) => part.type === 'dayPeriod')?.value ?? null
  const date = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now)
  return { time, period, date }
}

/** Milliseconds until the next minute starts, so the clock turns over on the minute. */
export function msUntilNextMinute(now: Date): number {
  return 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds())
}

/** Where Exit goes: the page Focus was opened from, kept in the link's state. */
export type FocusEntryState = { from?: string }
