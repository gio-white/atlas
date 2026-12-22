/**
 * Your colour: the one colour Atlas is drawn in (decision 0027). `index.css` derives every warm
 * tone from `--brand`, so setting it on `<html>` recolours the whole app at once. A device
 * preference, like the theme; `index.html` applies it before the first paint. The orb is drawn
 * on a canvas, so it takes the same colour from here (`brandTones`).
 */

import { useSyncExternalStore } from 'react'

/** The colours Settings offers. To add one, add a line; to change the default, change
 * `DEFAULT_BRAND` and `--brand` in `index.css`. */
export const BRANDS = [
  { id: 'peach', label: 'Peach', colour: '#e87a3e' },
  { id: 'gold', label: 'Gold', colour: '#d99a1e' },
  { id: 'rose', label: 'Rose', colour: '#e0637c' },
  { id: 'violet', label: 'Violet', colour: '#9a6fe0' },
  { id: 'teal', label: 'Teal', colour: '#1ea99a' },
] as const

export type BrandId = (typeof BRANDS)[number]['id']

export const DEFAULT_BRAND: BrandId = 'peach'
/** Holds the colour itself, so `index.html` can apply it without knowing the names. */
export const BRAND_STORAGE_KEY = 'atlas-colour'

const CHANGE_EVENT = 'atlas-colour'

function brandOf(colour: string | null): (typeof BRANDS)[number] {
  return BRANDS.find((brand) => brand.colour === colour) ?? BRANDS[0]
}

export function readBrand(): BrandId {
  try {
    return brandOf(localStorage.getItem(BRAND_STORAGE_KEY)).id
  } catch {
    return DEFAULT_BRAND
  }
}

/** Keeps the choice on this device and recolours the app at once. */
export function setBrand(id: BrandId): void {
  const { colour } = BRANDS.find((brand) => brand.id === id) ?? BRANDS[0]
  try {
    localStorage.setItem(BRAND_STORAGE_KEY, colour)
  } catch {
    // private mode / disabled storage
  }
  document.documentElement.style.setProperty('--brand', colour)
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

/** The colour in use, following changes from this tab and others. */
export function useBrand(): BrandId {
  return useSyncExternalStore(subscribe, readBrand, () => DEFAULT_BRAND)
}

/** `colour` moved toward `other` by `share` (0 … 1), both as `#rrggbb`. */
function blend(colour: string, other: string, share: number): string {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2]
    .map((i) => {
      const value = channel(colour, i) * (1 - share) + channel(other, i) * share
      return Math.round(value).toString(16).padStart(2, '0')
    })
    .join('')}`
}

/** The orb's two pairs in your colour: `audio` while a sound plays, and `idle`, the same colour
 * quieter and beside a dusk blue, at rest. */
export function brandTones(id: BrandId): {
  audio: readonly [string, string]
  idle: readonly [string, string]
} {
  const { colour } = BRANDS.find((brand) => brand.id === id) ?? BRANDS[0]
  const soft = blend(colour, '#ffffff', 0.4)
  return { audio: [soft, colour], idle: [blend(soft, '#8488c4', 0.12), '#8488c4'] }
}
