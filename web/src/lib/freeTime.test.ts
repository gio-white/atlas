import { describe, expect, it } from 'vitest'

import { dayGaps, nextFree } from './freeTime'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute)
const busy = (day: number, from: number, to: number) => ({
  start_at: at(day, from).toISOString(),
  end_at: at(day, to).toISOString(),
})
const HOURS = { from: 9 * 60, to: 18 * 60 }

describe('free time', () => {
  it('finds the gaps between what is planned, within the hours', () => {
    const taken = [busy(11, 10, 12), busy(11, 11, 13), busy(11, 17, 20)]
    expect(dayGaps('2026-11-11', taken, HOURS, at(10, 8))).toEqual([
      { date: '2026-11-11', start: 540, end: 600 },
      { date: '2026-11-11', start: 780, end: 1020 },
    ])
  })

  it('offers nothing in the past, and rounds now up to the next quarter', () => {
    expect(dayGaps('2026-11-09', [], HOURS, at(10, 8))).toEqual([])
    expect(dayGaps('2026-11-10', [], HOURS, at(10, 14, 20))[0].start).toBe(14 * 60 + 30)
  })

  it('takes the first gap long enough, on a later day when today is full', () => {
    const taken = [busy(10, 9, 17), busy(11, 10, 18)]
    expect(nextFree(60, taken, HOURS, at(10, 8))).toEqual({ date: '2026-11-10', minutes: 1020 })
    expect(nextFree(90, taken, HOURS, at(10, 8))).toEqual({ date: '2026-11-12', minutes: 540 })
    expect(nextFree(10 * 60, [], HOURS, at(10, 8))).toBeNull()
  })
})
