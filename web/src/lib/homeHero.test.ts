// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import {
  HERO_BACKGROUND_STORAGE_KEY,
  isHeroBackground,
  persistHeroBackground,
  QUOTES,
  quoteOfTheDay,
  readHeroBackground,
  shownBackground,
} from './homeHero'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

afterEach(() => store.clear())

describe('Home background', () => {
  it('knows the scenes, your own photo, and Plain', () => {
    for (const value of ['dusk', 'sea', 'night', 'own', 'plain']) {
      expect(isHeroBackground(value)).toBe(true)
    }
    expect(isHeroBackground('mountains')).toBe(false)
    expect(isHeroBackground(null)).toBe(false)
  })

  it('remembers the choice on this device, starting from Dusk', () => {
    expect(readHeroBackground()).toBe('dusk')
    persistHeroBackground('plain')
    expect(store.get(HERO_BACKGROUND_STORAGE_KEY)).toBe('plain')
    expect(readHeroBackground()).toBe('plain')
    store.set(HERO_BACKGROUND_STORAGE_KEY, 'nonsense')
    expect(readHeroBackground()).toBe('dusk')
  })

  it('shows your own photo only once there is one', () => {
    expect(shownBackground('own', false)).toBe('dusk')
    expect(shownBackground('own', true)).toBe('own')
    expect(shownBackground('sea', false)).toBe('sea')
  })
})

describe('quoteOfTheDay', () => {
  it('keeps one quote all day and moves to the next one the next day', () => {
    const today = quoteOfTheDay('2026-12-06')
    const index = QUOTES.indexOf(today)
    expect(index).toBeGreaterThanOrEqual(0)
    expect(quoteOfTheDay('2026-12-07')).toBe(QUOTES[(index + 1) % QUOTES.length])
  })

  it('always says who it is from, and where', () => {
    for (const quote of QUOTES) {
      expect(quote.author).not.toBe('')
      expect(quote.source).not.toBe('')
    }
  })
})
