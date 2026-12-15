import { afterEach, describe, expect, it, vi } from 'vitest'

import { CARD_SURFACE_STORAGE_KEY, isCardSurface, readCardSurface } from './cardSurface'

function stubStorage(value: string | null) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === CARD_SURFACE_STORAGE_KEY ? value : null),
  })
}

describe('card surface', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('knows its two surfaces', () => {
    expect(isCardSurface('frosted')).toBe(true)
    expect(isCardSurface('solid')).toBe(true)
    expect(isCardSurface('glass')).toBe(false)
    expect(isCardSurface(null)).toBe(false)
  })

  it('is frosted unless Solid was chosen on this device', () => {
    stubStorage(null)
    expect(readCardSurface()).toBe('frosted')
    stubStorage('nope')
    expect(readCardSurface()).toBe('frosted')
    stubStorage('solid')
    expect(readCardSurface()).toBe('solid')
  })
})
