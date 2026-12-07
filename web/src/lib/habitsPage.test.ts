import { describe, expect, it } from 'vitest'

import { dayResult, habit, WEEK_DAYS } from '@/pages/habits/testFixtures'

import type { HabitsWeek, HabitsWeekRow } from './api'
import { habitsStats, paceSentence, percent, shareDelta, targetFigure } from './habitsPage'

const KEPT = { done: 3, target: 4, share: 0.75 }

function row(slug: string, overrides: Partial<HabitsWeekRow> = {}): HabitsWeekRow {
  return {
    habit: habit(slug, slug),
    days: WEEK_DAYS.map((day, i) => dayResult(day, i < 3 ? 'done' : 'upcoming')),
    streak: { count: 3, period: 'day' },
    progress: null,
    target: { period: 'day', done: 3, target: 7, expected: 3, left: 4, pace: 'on_track' },
    best_streak: 9,
    kept: { done: 3, target: 3, share: 1 },
    kept_last_week: { done: 2, target: 3, share: 2 / 3 },
    kept_last_4_weeks: { done: 20, target: 28, share: 20 / 28 },
    trend: [{ week_start: WEEK_DAYS[0], done: 3, target: 3, share: 1 }],
    ...overrides,
  }
}

const VIEW: HabitsWeek = {
  as_of: WEEK_DAYS[2],
  week_start: WEEK_DAYS[0],
  week_end: WEEK_DAYS[6],
  rows: [
    row('read'),
    row('run', {
      streak: { count: 5, period: 'week' },
      target: { period: 'week', done: 0, target: 3, expected: 1, left: 3, pace: 'behind' },
    }),
  ],
  kept: KEPT,
  kept_last_week: { done: 1, target: 2, share: 0.5 },
  kept_last_4_weeks: { done: 30, target: 40, share: 0.75 },
  days: WEEK_DAYS.map((day, i) => ({ day, done: i < 3 ? 1 : 0, total: i < 3 ? 2 : 0 })),
  trend: [{ week_start: WEEK_DAYS[0], done: 3, target: 4, share: 0.75 }],
}

describe('habits page figures', () => {
  it('words a target and its pace', () => {
    const target = VIEW.rows[1].target
    if (target === null) throw new Error('target expected')
    expect(targetFigure(target)).toBe('0/3')
    expect(paceSentence(target)).toBe('0 of 3 this week, behind, 3 days left')
    expect(percent(null)).toBe('—')
    expect(shareDelta(KEPT, { done: 1, target: 2, share: 0.5 })).toBe(25)
  })

  it('adds up every habit when nothing is picked', () => {
    const stats = habitsStats(VIEW, null)
    expect(stats.row).toBeNull()
    expect(stats.checkIns).toEqual({ done: 3, target: 10, left: 7 })
    expect(stats.onTrack).toEqual({ count: 1, of: 2 })
    expect(stats.streak).toEqual({ figure: '5 weeks', note: 'run' })
    expect(stats.days[0]).toEqual({ day: WEEK_DAYS[0], share: 0.5, status: null })
    expect(stats.days[6].share).toBeNull()
  })

  it('reads one habit’s own figures when it is picked', () => {
    const stats = habitsStats(VIEW, 'read')
    expect(stats.row?.habit.slug).toBe('read')
    expect(stats.kept.share).toBe(1)
    expect(stats.checkIns).toEqual({ done: 3, target: 7, left: 4 })
    expect(stats.streak).toEqual({ figure: '3 days', note: 'Current streak' })
    expect(stats.bestStreak).toBe('9 days')
    expect(stats.days[0].status).toBe('done')
  })

  it('falls back to every habit for an unknown habit', () => {
    expect(habitsStats(VIEW, 'gone').row).toBeNull()
  })
})
