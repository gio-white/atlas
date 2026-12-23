/**
 * How Atlas draws its big cards (`.glass-panel`): frosted, blurring the background behind them,
 * or solid, the same tint without the blur. Blurring is the heaviest work while you scroll, so
 * Solid is there for a smoother page. A device preference, like the theme; Frosted is the
 * default. `index.html` applies it before the first paint.
 */

import { devicePreference } from '@/lib/devicePreference'

export type CardSurface = 'frosted' | 'solid'

export const CARD_SURFACES: readonly { id: CardSurface; label: string }[] = [
  { id: 'frosted', label: 'Frosted' },
  { id: 'solid', label: 'Solid' },
]

export const CARD_SURFACE_STORAGE_KEY = 'atlas-cards'
const DEFAULT_CARD_SURFACE: CardSurface = 'frosted'
/** The attribute on `<html>` that the stylesheet reads (`index.css`, `.glass-panel`). */
const CARD_SURFACE_ATTRIBUTE = 'data-cards'

export function isCardSurface(value: string | null): value is CardSurface {
  return CARD_SURFACES.some((surface) => surface.id === value)
}

const preference = devicePreference(
  CARD_SURFACE_STORAGE_KEY,
  (stored): CardSurface => (isCardSurface(stored) ? stored : DEFAULT_CARD_SURFACE),
)

export const readCardSurface = preference.read

function applyCardSurface(surface: CardSurface): void {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute(CARD_SURFACE_ATTRIBUTE, surface)
}

/** Keeps the choice on this device and redraws the cards at once. */
export function setCardSurface(surface: CardSurface): void {
  applyCardSurface(surface)
  preference.write(surface)
}

/** The card surface in use, following changes from this tab and others. */
export const useCardSurface = preference.use
