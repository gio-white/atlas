import { describe, expect, it } from 'vitest'

import type { DayFigures } from './api'
import {
  daysToLoad,
  heatLevel,
  heatSummary,
  MEASURES,
  monthDays,
  relativeDay,
  sameDayInMonth,
  shiftMonth,
} from './calendar'

function figures(day: string, values: Partial<DayFigures> = {}): DayFigures {
  return {
    day,
    sessions_kept: 0,
    sessions_total: 0,
    sessions_planned: 0,
    session_minutes: 0,
    tasks_completed: 0,
    habits_done: 0,
    habits_total: 0,
    sleep_minutes: null,
    screen_good: 0,
    screen_neutral: 0,
    screen_bad: 0,
    titles_finished: 0,
    ...values,
  }
}

describe('months', () => {
  it('draws every month on six Monday-first weeks, with the days around it', () => {
    const days = monthDays('2026-12') // 1 December 2026 is a Tuesday
    expect(days).toHaveLength(42)
    expect(days[0]).toBe('2026-11-30')
    expect(days[1]).toBe('2026-12-01')
    expect(days[41]).toBe('2027-01-10')
    expect(monthDays('2027-02')[0]).toBe('2027-02-01')
  })

  it('steps over the new year and keeps the day where the month has it', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-05', -12)).toBe('2025-05')
    expect(sameDayInMonth('2026-12-15', '2027-01')).toBe('2027-01-15')
    expect(sameDayInMonth('2027-01-31', '2027-02')).toBe('2027-02-28')
  })

  it('reads a month with the ones beside it, and a year whole', () => {
    expect(daysToLoad('month', '2026-12')).toEqual({ start: '2026-10-26', end: '2027-02-07' })
    expect(daysToLoad('year', '2028-03')).toEqual({ start: '2028-01-01', end: '2028-12-31' })
  })

  it('says how far a day is from today', () => {
    const today = '2026-12-22'
    expect(relativeDay('2026-12-22', today)).toBe('Today')
    expect(relativeDay('2026-12-21', today)).toBe('Yesterday')
    expect(relativeDay('2026-12-23', today)).toBe('Tomorrow')
    expect(relativeDay('2026-12-10', today)).toBe('12 days ago')
    expect(relativeDay('2027-01-01', today)).toBe('In 10 days')
  })
})

describe('the heat map', () => {
  it('puts a day on one of five fixed steps', () => {
    const slept = (minutes: number | null) =>
      heatLevel('sleep', figures('2026-12-01', { sleep_minutes: minutes }))
    expect([slept(240), slept(300), slept(419), slept(420), slept(480)]).toEqual([1, 2, 3, 4, 5])
    expect(slept(null)).toBeNull()
    expect(heatLevel('sleep', undefined)).toBeNull()
  })

  it('tells no habit done from no habit scheduled', () => {
    const day = (done: number, total: number) =>
      heatLevel('habits', figures('2026-12-01', { habits_done: done, habits_total: total }))
    expect(day(0, 4)).toBe(0)
    expect(day(0, 0)).toBeNull()
    expect(day(3, 4)).toBe(4)
    expect(day(4, 4)).toBe(5)
  })

  it('leaves a day without screen time, sessions or tasks uncoloured', () => {
    const empty = figures('2026-12-01')
    expect(heatLevel('screen', empty)).toBeNull()
    expect(heatLevel('sessions', empty)).toBeNull()
    expect(heatLevel('tasks', empty)).toBeNull()
  })

  it('writes a day and a whole month in words', () => {
    const days = [
      figures('2026-12-01', { sleep_minutes: 420, habits_done: 1, habits_total: 2 }),
      figures('2026-12-02', { sleep_minutes: 480, habits_done: 2, habits_total: 2 }),
      figures('2026-12-03', { session_minutes: 90, sessions_kept: 1, sessions_total: 2 }),
    ]
    expect(MEASURES.habits.long(days[0])).toBe('1 of 2 habits done')
    expect(MEASURES.sessions.long(days[2])).toBe('1h 30m in 1 session')
    expect(heatSummary('sleep', days)).toBe('7h 30m asleep on average, over 2 nights')
    expect(heatSummary('habits', days)).toBe('75% of habits done, over 2 days')
    expect(heatSummary('tasks', days)).toBe('Nothing recorded here yet.')
  })
})
