import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DOCK_MAX_SCALE,
  DOCK_REACH,
  DOCK_STORAGE_KEY,
  dockScale,
  isDockMode,
  nearDock,
  readDockMode,
} from './dock'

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

describe('dock magnification', () => {
  it('grows most under the pointer and not at all past its reach', () => {
    expect(dockScale(0)).toBeCloseTo(DOCK_MAX_SCALE)
    expect(dockScale(DOCK_REACH)).toBe(1)
    expect(dockScale(DOCK_REACH * 3)).toBe(1)
  })

  it('is the same either side and shrinks with distance', () => {
    expect(dockScale(-40)).toBeCloseTo(dockScale(40))
    expect(dockScale(20)).toBeGreaterThan(dockScale(50))
    expect(dockScale(50)).toBeGreaterThan(1)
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
