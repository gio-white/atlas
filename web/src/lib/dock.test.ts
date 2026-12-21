import { afterEach, describe, expect, it, vi } from 'vitest'

import { DOCK_STORAGE_KEY, isDockMode, nearDock, nextDockIndex, readDockMode } from './dock'

function stubStorage(value: string | null) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === DOCK_STORAGE_KEY ? value : null),
  })
}

describe('dock mode', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('knows its two modes', () => {
    expect(isDockMode('auto')).toBe(true)
    expect(isDockMode('always')).toBe(true)
    expect(isDockMode('never')).toBe(false)
    expect(isDockMode(null)).toBe(false)
  })

  it('hides until needed unless Always show was chosen on this device', () => {
    stubStorage(null)
    expect(readDockMode()).toBe('auto')
    stubStorage('nope')
    expect(readDockMode()).toBe('auto')
    stubStorage('always')
    expect(readDockMode()).toBe('always')
  })
})

describe('dock keyboard', () => {
  it('steps with the arrow keys and wraps around', () => {
    expect(nextDockIndex('ArrowRight', 0, 6)).toBe(1)
    expect(nextDockIndex('ArrowRight', 5, 6)).toBe(0)
    expect(nextDockIndex('ArrowLeft', 0, 6)).toBe(5)
    expect(nextDockIndex('ArrowUp', 3, 6)).toBe(2)
  })

  it('jumps to the ends with Home and End and leaves other keys alone', () => {
    expect(nextDockIndex('Home', 4, 6)).toBe(0)
    expect(nextDockIndex('End', 1, 6)).toBe(5)
    expect(nextDockIndex('Enter', 1, 6)).toBeNull()
  })
})

describe('reaching for the dock', () => {
  const view = { width: 1440, height: 900 }

  it('counts the bottom centre, within the zone', () => {
    expect(nearDock(720, 870, view, 400, 64)).toBe(true)
    expect(nearDock(720, 820, view, 400, 64)).toBe(false)
  })

  it('ignores the bottom corners, except the very edge', () => {
    expect(nearDock(40, 870, view, 400, 64)).toBe(false)
    expect(nearDock(40, 897, view, 400, 64)).toBe(true)
  })
})
