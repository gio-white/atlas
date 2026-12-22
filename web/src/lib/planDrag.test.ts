import { describe, expect, it } from 'vitest'

import {
  minutesAt,
  moveWindow,
  placeWindow,
  rescheduleNote,
  resizedMinutes,
  sessionMinutes,
  spanOf,
  timeOf,
} from './planDrag'

describe('planDrag', () => {
  it('snaps a pointer to 15 minutes within the day', () => {
    expect(minutesAt(10 * 48 + 16, 48)).toBe(615)
    expect(minutesAt(-20, 48)).toBe(0)
    expect(minutesAt(24 * 48 + 50, 48)).toBe(24 * 60 - 15)
    expect(timeOf(615)).toBe('10:15')
  })

  it('sizes a new session from what is left of the estimate', () => {
    expect(sessionMinutes({ estimate_minutes: null, planned_minutes: 0 })).toBe(60)
    expect(sessionMinutes({ estimate_minutes: 100, planned_minutes: 30 })).toBe(75)
    expect(sessionMinutes({ estimate_minutes: 60, planned_minutes: 90 })).toBe(60)
    expect(sessionMinutes({ estimate_minutes: 5, planned_minutes: 0 })).toBe(15)
    expect(sessionMinutes({ estimate_minutes: 600, planned_minutes: 0 })).toBe(240)
  })

  it('keeps a placed session inside its day', () => {
    const late = placeWindow('2026-11-10', 23 * 60 + 30, 90)
    expect(late.minutes).toBe(30)
    expect(new Date(late.end_at).getDate()).toBe(11)
    expect(new Date(late.end_at).getHours()).toBe(0)
    const normal = placeWindow('2026-11-10', 9 * 60, 60)
    expect(new Date(normal.start_at).getHours()).toBe(9)
    expect(new Date(normal.end_at).getHours()).toBe(10)
  })

  it('moves a session keeping its length', () => {
    const block = {
      start_at: new Date(2026, 10, 10, 9, 0).toISOString(),
      end_at: new Date(2026, 10, 10, 10, 30).toISOString(),
    }
    const moved = moveWindow(block, '2026-11-12', 14 * 60)
    expect(new Date(moved.start_at).getHours()).toBe(14)
    expect(new Date(moved.end_at).getTime() - new Date(moved.start_at).getTime()).toBe(5400000)
  })

  it('keeps a moved session inside its day', () => {
    const block = {
      start_at: new Date(2026, 10, 10, 9, 0).toISOString(),
      end_at: new Date(2026, 10, 10, 10, 30).toISOString(),
    }
    const moved = moveWindow(block, '2026-11-12', 23 * 60 + 30)
    expect(new Date(moved.start_at).getHours()).toBe(22)
    expect(moved.end_at).toBe(new Date(2026, 10, 13).toISOString())
  })

  it('draws and resizes within limits', () => {
    expect(spanOf(600, 660)).toEqual({ start: 600, minutes: 60 })
    expect(spanOf(660, 600)).toEqual({ start: 600, minutes: 60 })
    expect(spanOf(600, 600).minutes).toBe(15)
    expect(resizedMinutes(600, 540)).toBe(15)
    expect(resizedMinutes(23 * 60, 24 * 60 + 30)).toBe(60)
  })

  it('says why a task needs a new time', () => {
    const start = new Date(2026, 10, 10, 9, 0).toISOString()
    expect(rescheduleNote('unconfirmed', { start_at: start }, null)).toBe(
      'Not confirmed · Tue 10 Nov 09:00',
    )
    expect(rescheduleNote('missed', { start_at: start }, null)).toMatch(/^Didn’t happen/)
    expect(rescheduleNote('overdue', null, '2026-11-02')).toBe('Was due Mon 2 Nov')
  })
})
