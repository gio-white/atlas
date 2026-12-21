/**
 * The navigation dock at the bottom of the screen (`components/shell/Dock.tsx`): whether it
 * hides until you reach for it or always shows, and how the arrow keys move between its icons. The
 * choice is a device preference, like the theme; "Hide until needed" is the default.
 */

import { useSyncExternalStore } from 'react'

export type DockMode = 'auto' | 'always'

export const DOCK_MODES: readonly { id: DockMode; label: string }[] = [
  { id: 'auto', label: 'Hide until needed' },
  { id: 'always', label: 'Always show' },
]

export const DOCK_STORAGE_KEY = 'atlas-dock'
export const DEFAULT_DOCK_MODE: DockMode = 'auto'

const CHANGE_EVENT = 'atlas-dock'

export function isDockMode(value: string | null): value is DockMode {
  return DOCK_MODES.some((mode) => mode.id === value)
}

export function readDockMode(): DockMode {
  try {
    const value = localStorage.getItem(DOCK_STORAGE_KEY)
    return isDockMode(value) ? value : DEFAULT_DOCK_MODE
  } catch {
    return DEFAULT_DOCK_MODE
  }
}

/** Keeps the choice on this device; the dock follows at once. */
export function setDockMode(mode: DockMode): void {
  try {
    localStorage.setItem(DOCK_STORAGE_KEY, mode)
  } catch {
    // private mode / disabled storage
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The dock mode in use, following changes from this tab and others. */
export function useDockMode(): DockMode {
  return useSyncExternalStore(subscribe, readDockMode, () => DEFAULT_DOCK_MODE)
}

/**
 * Where keyboard focus goes in the dock (`count` icons, `index` focused now) for a key: the arrow
 * keys step left and right and wrap around, Home and End jump to the ends. `null` for any other
 * key, which the dock leaves alone.
 */
export function nextDockIndex(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * Whether a pointer at (`x`, `y`) is close enough to the dock to show it: within `zone` pixels
 * of the bottom and no further sideways from the centre than half the dock plus `margin`, or
 * right at the bottom edge (6px) anywhere.
 */
export function nearDock(
  x: number,
  y: number,
  view: { width: number; height: number },
  dockWidth: number,
  zone: number,
  margin = 120,
): boolean {
  const fromBottom = view.height - y
  if (fromBottom <= 6) return true
  return fromBottom <= zone && Math.abs(x - view.width / 2) <= dockWidth / 2 + margin
}
