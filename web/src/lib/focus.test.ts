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

  it('never opens a mode that is not built yet, or an unknown one', () => {
    const notReady = FOCUS_MODES.filter((mode) => !mode.ready).map((mode) => mode.id)
    expect(notReady).toEqual(['timer', 'music', 'image'])
    for (const id of notReady) expect(resolveFocusMode(id, id)).toBe('clock')
    expect(resolveFocusMode('disco', 'nope')).toBe('clock')
  })
})

describe('clockFace', () => {
  const evening = new Date(2026, 11, 6, 21, 5, 30)

  it('writes a 24-hour clock without a period', () => {
    expect(clockFace(evening, 'en-GB')).toEqual({
      time: '21:05',
      period: null,
      date: 'Sunday 6 December',
    })
  })

  it('splits off AM / PM where the locale uses a 12-hour clock', () => {
    const face = clockFace(evening, 'en-US')
    expect(face.time).toBe('9:05')
    expect(face.period).toBe('PM')
    expect(face.date).toBe('Sunday, December 6')
  })
})

describe('msUntilNextMinute', () => {
  it('counts down to the start of the next minute', () => {
    expect(msUntilNextMinute(new Date(2026, 11, 6, 9, 41, 0, 0))).toBe(60_000)
    expect(msUntilNextMinute(new Date(2026, 11, 6, 9, 41, 59, 750))).toBe(250)
  })
})
