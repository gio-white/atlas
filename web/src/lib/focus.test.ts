import { describe, expect, it } from 'vitest'

import { clockFace, FOCUS_MODES, msUntilNextMinute, resolveFocusMode } from './focus'

describe('focus modes', () => {
  it('opens Clock when nothing is chosen', () => {
    expect(resolveFocusMode(null, null)).toBe('clock')
  })

  it('prefers the address, then the last mode used', () => {
    expect(resolveFocusMode('clock', 'timer')).toBe('clock')
    expect(resolveFocusMode(null, 'clock')).toBe('clock')
  })

  it('opens any tool by name, and Clock for an unknown one', () => {
    for (const mode of FOCUS_MODES) expect(resolveFocusMode(mode.id, null)).toBe(mode.id)
    expect(resolveFocusMode('disco', 'nope')).toBe('clock')
  })
})

describe('clockFace', () => {
  const evening = new Date(2026, 11, 6, 21, 5, 30)

  it('writes a 24-hour clock and a short date, whatever the device speaks', () => {
    expect(clockFace(evening)).toEqual({
      time: '21:05',
      date: 'Sun 6 Dec',
    })
  })
})

describe('msUntilNextMinute', () => {
  it('counts down to the start of the next minute', () => {
    expect(msUntilNextMinute(new Date(2026, 11, 6, 9, 41, 0, 0))).toBe(60_000)
    expect(msUntilNextMinute(new Date(2026, 11, 6, 9, 41, 59, 750))).toBe(250)
  })
})
