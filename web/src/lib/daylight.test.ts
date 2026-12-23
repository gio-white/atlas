import { describe, expect, it } from 'vitest'

import { daylight } from './daylight'

const clock = (at: Date | undefined, zone: string) =>
  at?.toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' })

/** Minutes between two "HH:mm" times. */
function apart(a: string | undefined, b: string): number {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  return Math.abs(minutes(a ?? '00:00') - minutes(b))
}

describe('daylight', () => {
  it('knows the shortest and the longest day in Rome', () => {
    const winter = daylight('2026-12-22', 'Europe/Rome')
    expect(apart(clock(winter?.sunrise, 'Europe/Rome'), '07:35')).toBeLessThanOrEqual(3)
    expect(apart(clock(winter?.sunset, 'Europe/Rome'), '16:42')).toBeLessThanOrEqual(3)
    const summer = daylight('2026-06-21', 'Europe/Rome')
    expect(apart(clock(summer?.sunrise, 'Europe/Rome'), '05:35')).toBeLessThanOrEqual(3)
    expect(apart(clock(summer?.sunset, 'Europe/Rome'), '20:48')).toBeLessThanOrEqual(3)
  })

  it('turns the seasons round south of the equator', () => {
    const hours = (day: string) => {
      const sun = daylight(day, 'Australia/Sydney')
      return sun === null ? 0 : (sun.sunset.getTime() - sun.sunrise.getTime()) / 3_600_000
    }
    expect(hours('2026-12-22')).toBeGreaterThan(14)
    expect(hours('2026-06-21')).toBeLessThan(10)
  })

  it('says nothing for a zone it has no city for', () => {
    expect(daylight('2026-12-22', 'Etc/UTC')).toBeNull()
  })
})
