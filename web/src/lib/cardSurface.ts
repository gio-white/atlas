/**
 * How Atlas draws its big cards (`.glass-panel`): frosted, blurring the background behind them,
 * or solid, the same tint without the blur. Blurring is the heaviest work while you scroll, so
 * Solid is there for a smoother page. A device preference, like the theme; Frosted is the
 * default. `index.html` applies it before the first paint.
 */

import { useSyncExternalStore } from 'react'

export type CardSurface = 'frosted' | 'solid'

export const CARD_SURFACES: readonly { id: CardSurface; label: string }[] = [
  { id: 'frosted', label: 'Frosted' },
  { id: 'solid', label: 'Solid' },
]

export const CARD_SURFACE_STORAGE_KEY = 'atlas-cards'
export const DEFAULT_CARD_SURFACE: CardSurface = 'frosted'
/** The attribute on `<html>` that the stylesheet reads (`index.css`, `.glass-panel`). */
export const CARD_SURFACE_ATTRIBUTE = 'data-cards'

const CHANGE_EVENT = 'atlas-cards'

export function isCardSurface(value: string | null): value is CardSurface {
  return CARD_SURFACES.some((surface) => surface.id === value)
}

export function readCardSurface(): CardSurface {
  try {
    const value = localStorage.getItem(CARD_SURFACE_STORAGE_KEY)
    return isCardSurface(value) ? value : DEFAULT_CARD_SURFACE
  } catch {
    return DEFAULT_CARD_SURFACE
  }
}

export function applyCardSurface(surface: CardSurface): void {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute(CARD_SURFACE_ATTRIBUTE, surface)
}

/** Keeps the choice on this device and redraws the cards at once. */
export function setCardSurface(surface: CardSurface): void {
  try {
    localStorage.setItem(CARD_SURFACE_STORAGE_KEY, surface)
  } catch {
    // private mode / disabled storage
  }
  applyCardSurface(surface)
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

/** The card surface in use, following changes from this tab and others. */
export function useCardSurface(): CardSurface {
  return useSyncExternalStore(subscribe, readCardSurface, () => DEFAULT_CARD_SURFACE)
}
