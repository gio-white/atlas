import { describe, expect, it } from 'vitest'

import { parsePeriod, periodLabel } from './period'

describe('periodLabel', () => {
  it('names the whole period, also on its first day', () => {
    expect(periodLabel('2026-12-21', 'week')).toBe('21–27 Dec 2026')
    expect(periodLabel('2026-12-21', 'day')).toBe('Mon 21 Dec')
    expect(periodLabel('2026-12-01', 'month')).toBe('December 2026')
  })
})

describe('parsePeriod', () => {
  it('falls back to a week', () => {
    expect(parsePeriod(null)).toBe('week')
    expect(parsePeriod('year')).toBe('week')
    expect(parsePeriod('month')).toBe('month')
  })
})
