import { describe, expect, it } from 'vitest'

import type { HabitDayResult, HabitTarget } from '@/lib/api'

import {
  focusLinkFor,
  heatmapWeeks,
  paintChanges,
  paintedResult,
  paintModeFor,
  reachedTarget,
  ringPieces,
  ringShare,
  ringWords,
  sparkPaths,
  sparkPoints,
  steppable,
  stepsBetween,
  stepTimes,
} from './habitMatrix'

const day = (iso: string, status: HabitDayResult['status']): HabitDayResult => ({
  day: iso,
  status,
  reason: null,
  value: null,
})

const target = (done: number, of: number, pace: HabitTarget['pace'] = 'on_track'): HabitTarget => ({
  period: 'day',
  done,
  target: of,
  extra: 0,
  expected: 0,
  left: 0,
  pace,
})

describe('habit matrix', () => {
  it('fills the ring to Done over the target and names it', () => {
    expect(ringShare(target(4, 5))).toBe(0.8)
    expect(ringShare(target(9, 5))).toBe(1)
    expect(ringShare(null)).toBe(0)
    expect(ringWords(target(4, 5))).toBe('4/5')
    expect(ringWords(target(5, 5, 'kept'))).toBe('met')
    expect(ringPieces(target(1, 3))).toEqual([true, false, false])
    expect(ringPieces(target(10, 31))).toBeNull()
    expect(reachedTarget(target(4, 5), target(5, 5))).toBe(true)
    expect(reachedTarget(target(5, 5), target(5, 5))).toBe(false)
  })

  it('paints from the first day pressed: a Done day clears, any other ticks', () => {
    expect(paintModeFor(day('2026-12-21', 'done'))).toBe('clear')
    expect(paintModeFor(day('2026-12-21', 'open'))).toBe('tick')
    expect(paintChanges('tick', day('2026-12-21', 'done'))).toBe(false)
    expect(paintChanges('clear', day('2026-12-20', 'not_done'))).toBe(false)
    expect(stepsBetween(1, 4)).toEqual([2, 3, 4])
    expect(stepsBetween(4, 2)).toEqual([3, 2])
    expect(stepsBetween(2, 2)).toEqual([])
    expect(paintedResult(day('2026-12-21', 'done'), 'clear', '2026-12-21').status).toBe('open')
    expect(paintedResult(day('2026-12-20', 'done'), 'clear', '2026-12-21').status).toBe('not_done')
    expect(paintedResult(day('2026-12-20', 'blank'), 'tick', '2026-12-21').status).toBe('done')
  })

  it('lays the heatmap out in Monday-first weeks with notes', () => {
    const recent = [day('2026-12-21', 'open'), day('2026-12-20', 'done'), day('2026-12-16', 'done')]
    const weeks = heatmapWeeks(recent, [{ day: '2026-12-20', text: 'Long', updated_at: '' }])
    expect(weeks).toHaveLength(2)
    expect(weeks[0][0].day).toBe('2026-12-14')
    expect(weeks[0][2]).toEqual({ day: '2026-12-16', status: 'done', note: null })
    expect(weeks[0][6]).toEqual({ day: '2026-12-20', status: 'done', note: 'Long' })
    expect(weeks[1][0].status).toBe('open')
    expect(weeks[1][1].status).toBeNull()
  })

  it('draws the sparkline from the shares, carrying a gap', () => {
    const points = sparkPoints(
      [
        { start: 'a', end: 'a', done: 1, target: 2, share: 0.5 },
        { start: 'b', end: 'b', done: 0, target: 0, share: null },
        { start: 'c', end: 'c', done: 2, target: 2, share: 1 },
      ],
      100,
      50,
    )
    expect(points).toEqual([
      [0, 25],
      [50, 25],
      [100, 0],
    ])
    const { line, area } = sparkPaths(points, 50)
    expect(line.startsWith('M0,25 C')).toBe(true)
    expect(area.endsWith('L100,50 L0,50 Z')).toBe(true)
  })

  it('steps a weekly or monthly count within its limits', () => {
    expect(steppable({ frequency: 'times_a_week', times: 3 })).toBe(true)
    expect(steppable({ frequency: 'every_day', times: null })).toBe(false)
    expect(stepTimes({ frequency: 'times_a_week', times: 7 }, 1)).toBe(7)
    expect(stepTimes({ frequency: 'times_a_month', times: 1 }, -1)).toBe(1)
    expect(stepTimes({ frequency: 'times_a_month', times: 10 }, 1)).toBe(11)
  })

  it('links to a 25-minute focus block for the habit', () => {
    expect(focusLinkFor('Deep work')).toBe('/focus?mode=timer&for=Deep+work&minutes=25')
  })
})
