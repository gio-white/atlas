/**
 * Home's hero: the background you pick for it and the line of the day under the clock. Both
 * stay on this device; your own photo is kept in this browser (`focusImageStore`, slot `home`).
 */

import { SCENES, type SceneId } from '@/components/focus/scenes'

/** A built-in scene, your own photo, or no picture at all (Plain). */
export type HeroBackground = SceneId | 'own' | 'plain'

export const HERO_BACKGROUND_STORAGE_KEY = 'atlas-home-background'
export const DEFAULT_HERO_BACKGROUND: HeroBackground = 'dusk'

export function isHeroBackground(value: string | null): value is HeroBackground {
  return value === 'own' || value === 'plain' || SCENES.some((scene) => scene.id === value)
}

export function readHeroBackground(): HeroBackground {
  try {
    const value = localStorage.getItem(HERO_BACKGROUND_STORAGE_KEY)
    return isHeroBackground(value) ? value : DEFAULT_HERO_BACKGROUND
  } catch {
    return DEFAULT_HERO_BACKGROUND
  }
}

export function persistHeroBackground(value: HeroBackground): void {
  try {
    localStorage.setItem(HERO_BACKGROUND_STORAGE_KEY, value)
  } catch {
    // private mode / disabled storage
  }
}

/** What to draw: your own photo only once it has loaded, else the default scene. */
export function shownBackground(choice: HeroBackground, hasOwn: boolean): HeroBackground {
  return choice === 'own' && !hasOwn ? DEFAULT_HERO_BACKGROUND : choice
}

/** Short lines for under the clock, one a day, in this order. */
export const DAILY_LINES: readonly string[] = [
  'Consistency turns ambitions into reality.',
  'Small steps, every day.',
  'Do the next right thing.',
  'Progress over perfection.',
  'Show up, then keep going.',
  'One focused hour beats a scattered day.',
  'Rest is part of the work.',
  'Make today count, gently.',
  'Start where you are.',
  'Habits are votes for who you want to be.',
  'Less, but better.',
  'Finish what matters first.',
  'The plan is a guide, not a cage.',
  'Keep the promise you made yourself.',
]

/** The line for a local `YYYY-MM-DD` day: the same all day, the next one tomorrow. */
export function lineOfTheDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const days = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
  return DAILY_LINES[((days % DAILY_LINES.length) + DAILY_LINES.length) % DAILY_LINES.length]
}

/** Window event the header's Style button sends to open Home's background picker. */
export const OPEN_HOME_STYLE_EVENT = 'atlas:open-home-style'

/** Opens Home's background picker (Home listens while it is shown). */
export function openHomeStyle(): void {
  window.dispatchEvent(new Event(OPEN_HOME_STYLE_EVENT))
}
