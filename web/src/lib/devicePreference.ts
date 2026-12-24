/**
 * Choices kept on this device, in `localStorage`: a string under a key, or a whole preference that
 * the app follows at once in every tab (`devicePreference`). Storage can be full, blocked or
 * missing (private windows); a choice then lasts until the page is reloaded or changes.
 */

import { useSyncExternalStore } from 'react'

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not kept: see above.
  }
}

export function forgetStored(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing was kept.
  }
}

export type DevicePreference<T> = {
  read: () => T
  /** Keeps the choice and tells everything on screen that shows it. */
  write: (value: T) => void
  /** The choice in use, following changes from this tab and others. */
  use: () => T
}

/**
 * A preference stored under `key`. `parse` turns what is stored (null when nothing is) into the
 * value, falling back to the default; `format` is its way back, the value itself by default.
 */
export function devicePreference<T>(
  key: string,
  parse: (stored: string | null) => T,
  format: (value: T) => string = String,
): DevicePreference<T> {
  // The same stored text gives the same value, so an object does not redraw what reads it.
  let last: { stored: string | null; value: T } | null = null
  const read = () => {
    const stored = readStored(key)
    if (last === null || last.stored !== stored) last = { stored, value: parse(stored) }
    return last.value
  }
  const subscribe = (onChange: () => void) => {
    window.addEventListener(key, onChange)
    window.addEventListener('storage', onChange)
    return () => {
      window.removeEventListener(key, onChange)
      window.removeEventListener('storage', onChange)
    }
  }
  return {
    read,
    write: (value) => {
      writeStored(key, format(value))
      window.dispatchEvent(new Event(key))
    },
    use: () => useSyncExternalStore(subscribe, read, () => parse(null)),
  }
}
