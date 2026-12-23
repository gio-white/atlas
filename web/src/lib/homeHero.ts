/**
 * Home's hero: the background you pick for it, the quote of the day, and whether the focus tools
 * show beside it. The choices stay on this device; your own photo is kept in this browser (`focusImageStore`, slot `home`).
 */

import { useSyncExternalStore } from 'react'

import { SCENES, type SceneId } from '@/components/focus/scenes'

/** A built-in scene, your own photo, or no picture at all (Plain). */
export type HeroBackground = SceneId | 'own' | 'plain'

export const HERO_BACKGROUND_STORAGE_KEY = 'atlas-home-background'
const DEFAULT_HERO_BACKGROUND: HeroBackground = 'dusk'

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

/** Something worth a thought, and who said it. */
export type Quote = { text: string; author: string; source: string }

/** One a day, in this order. Only lines whose author and source are known; no unsourced ones. */
export const QUOTES: readonly Quote[] = [
  {
    text: 'How we spend our days is, of course, how we spend our lives.',
    author: 'Annie Dillard',
    source: 'The Writing Life',
  },
  {
    text: 'It is not that we have a short time to live, but that we waste a lot of it.',
    author: 'Seneca',
    source: 'On the Shortness of Life',
  },
  {
    text: 'Tell me, what is it you plan to do with your one wild and precious life?',
    author: 'Mary Oliver',
    source: 'The Summer Day',
  },
  {
    text: 'My experience is what I agree to attend to.',
    author: 'William James',
    source: 'The Principles of Psychology',
  },
  {
    text: 'What stands in the way becomes the way.',
    author: 'Marcus Aurelius',
    source: 'Meditations',
  },
  {
    text: 'Life can only be understood backwards; but it must be lived forwards.',
    author: 'Søren Kierkegaard',
    source: 'Journals',
  },
  {
    text: 'Attention is the rarest and purest form of generosity.',
    author: 'Simone Weil',
    source: 'Letter to Joë Bousquet',
  },
  {
    text: 'A journey of a thousand miles begins with a single step.',
    author: 'Lao Tzu',
    source: 'Tao Te Ching',
  },
  {
    text: 'Pay attention. Be astonished. Tell about it.',
    author: 'Mary Oliver',
    source: 'Sometimes',
  },
  {
    text: 'We are what we repeatedly do. Excellence, then, is not an act but a habit.',
    author: 'Will Durant',
    source: 'The Story of Philosophy',
  },
  {
    text: 'What is now proved was once only imagined.',
    author: 'William Blake',
    source: 'The Marriage of Heaven and Hell',
  },
  {
    text: 'Ye were not made to live like unto brutes, but for pursuit of virtue and of knowledge.',
    author: 'Dante Alighieri',
    source: 'Inferno, canto XXVI',
  },
  {
    text: 'Adopt the pace of nature: her secret is patience.',
    author: 'Ralph Waldo Emerson',
    source: 'Education',
  },
  {
    text: 'The days are long, but the years are short.',
    author: 'Gretchen Rubin',
    source: 'The Happiness Project',
  },
]

/** The quote for a local `YYYY-MM-DD` day: the same all day, the next one tomorrow. */
export function quoteOfTheDay(isoDate: string): Quote {
  const [year, month, day] = isoDate.split('-').map(Number)
  const days = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
  return QUOTES[((days % QUOTES.length) + QUOTES.length) % QUOTES.length]
}

/** Window event the header's Style button sends to open Home's background picker. */
export const OPEN_HOME_STYLE_EVENT = 'atlas:open-home-style'

/** Opens Home's background picker (Home listens while it is shown). */
export function openHomeStyle(): void {
  window.dispatchEvent(new Event(OPEN_HOME_STYLE_EVENT))
}

export const FOCUS_TOOLS_STORAGE_KEY = 'atlas-home-tools'
const FOCUS_TOOLS_EVENT = 'atlas-home-tools'

/** Settings > Appearance > Focus tools, also in the orb's menu on Home. */
export const FOCUS_TOOLS_SHOWS = [
  { id: 'shown', label: 'Shown' },
  { id: 'hidden', label: 'Hidden' },
] as const
export type FocusToolsShow = (typeof FOCUS_TOOLS_SHOWS)[number]['id']

export function readFocusTools(): FocusToolsShow {
  try {
    return localStorage.getItem(FOCUS_TOOLS_STORAGE_KEY) === 'hidden' ? 'hidden' : 'shown'
  } catch {
    return 'shown'
  }
}

/** Shows or hides the focus tools on Home, on this device. */
export function setFocusTools(value: FocusToolsShow): void {
  try {
    localStorage.setItem(FOCUS_TOOLS_STORAGE_KEY, value)
  } catch {
    // private mode / disabled storage
  }
  window.dispatchEvent(new Event(FOCUS_TOOLS_EVENT))
}

function subscribeFocusTools(onChange: () => void): () => void {
  window.addEventListener(FOCUS_TOOLS_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(FOCUS_TOOLS_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useFocusTools(): FocusToolsShow {
  return useSyncExternalStore(subscribeFocusTools, readFocusTools, () => 'shown')
}
