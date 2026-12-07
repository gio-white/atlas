// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import {
  daysToLoad,
  readCardView,
  recentWeeks,
  saveCardView,
  weekAverage,
  weekSpanLabel,
  weekSpanLines,
} from './homeWeeks'

beforeEach(() => localStorage.clear())

// Thursday 12 Nov 2026; its week runs Monday 9 to Sunday 15.
const AS_OF = '2026-11-12'

describe('recentWeeks and daysToLoad', () => {
  it('lists the Mondays of the last five weeks, ending with the As of day', () => {
    expect(recentWeeks(AS_OF)).toEqual([
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
    ])
    expect(recentWeeks('2026-11-09', 2)).toEqual(['2026-11-02', '2026-11-09'])
  })

  it('loads every day from the first Monday through the As of day', () => {
    expect(daysToLoad(AS_OF)).toBe(32)
    expect(daysToLoad('2026-11-09')).toBe(29)
    expect(daysToLoad('2026-11-15')).toBe(35)
  })
})

describe('weekAverage', () => {
  const values: Record<string, { asleep: number }> = {
    '2026-11-09': { asleep: 420 },
    '2026-11-11': { asleep: 480 },
    '2026-11-14': { asleep: 600 },
  }
  const on = (day: string) => values[day] ?? null

  it('averages only the days that have data, up to the As of day', () => {
    expect(weekAverage('2026-11-09', AS_OF, on)).toEqual({ days: 2, average: { asleep: 450 } })
    expect(weekAverage('2026-11-09', '2026-11-15', on)).toEqual({
      days: 3,
      average: { asleep: 500 },
    })
  })

  it('is null for a week with no data', () => {
    expect(weekAverage('2026-11-02', AS_OF, on)).toBeNull()
  })
})

describe('weekSpanLabel', () => {
  it('names a week by its span, with the month once when it stays in one month', () => {
    expect(weekSpanLabel('2026-11-09')).toBe('9–15 Nov')
    expect(weekSpanLabel('2026-11-30')).toBe('30 Nov–6 Dec')
  })
})

describe('card view', () => {
  it('starts on Day and remembers the choice per card', () => {
    expect(readCardView('sleep')).toBe('day')
    saveCardView('sleep', 'week')
    expect(readCardView('sleep')).toBe('week')
    expect(readCardView('screen')).toBe('day')
  })
})

describe('weekSpanLines', () => {
  it('splits the span into days and months for a narrow bar', () => {
    expect(weekSpanLines('2026-11-23')).toEqual({ days: '23–29', months: 'Nov' })
    expect(weekSpanLines('2026-11-30')).toEqual({ days: '30–6', months: 'Nov–Dec' })
  })
})
