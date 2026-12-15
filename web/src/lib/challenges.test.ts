import { describe, expect, it } from 'vitest'

import type { Challenge, ChallengesView } from './api'
import {
  catalogHabitLine,
  catalogTotalLine,
  homeChallenges,
  lastDay,
  parseTiers,
  percent,
  statusLine,
  tierLine,
  totalFigure,
} from './challenges'

function challenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: 1,
    template: 'read-every-day',
    author: 'Atlas',
    title: 'Read every day',
    description: null,
    badge: 'book',
    difficulty: 'normal',
    tiers: [
      { tier: 'bronze', threshold: 80 },
      { tier: 'silver', threshold: 90 },
      { tier: 'gold', threshold: 100 },
    ],
    reward: null,
    starts_on: '2026-11-02',
    ends_on: '2026-11-08',
    days: 7,
    day: 4,
    days_left: 4,
    state: 'running',
    completion: 0.57,
    expected: 0.43,
    pace: 'on_track',
    tier: null,
    next_tier: { tier: 'bronze', threshold: 80 },
    habits: [],
    totals: [],
    locked: true,
    abandoned_at: null,
    created_at: '2026-11-01T10:00:00Z',
    ...overrides,
  }
}

describe('challenges', () => {
  it('words where a challenge stands', () => {
    expect(statusLine(challenge())).toBe('Day 4 of 7 · 4 days left')
    expect(statusLine(challenge({ days_left: 1, day: 7 }))).toBe('Day 7 of 7 · Last day')
    expect(statusLine(challenge({ state: 'finished', tier: 'gold' }))).toMatch(/Gold earned$/)
    expect(statusLine(challenge({ state: 'finished', tier: null }))).toMatch(/No tier$/)
    expect(statusLine(challenge({ state: 'abandoned' }))).toBe('Abandoned')
  })

  it('names the tier so far and the next one', () => {
    expect(tierLine(challenge())).toBe('Bronze at 80%')
    expect(
      tierLine(challenge({ tier: 'bronze', next_tier: { tier: 'silver', threshold: 90 } })),
    ).toBe('Bronze so far · Silver at 90%')
    expect(tierLine(challenge({ state: 'finished' }))).toBeNull()
  })

  it('floors percentages so a tier is never shown before it is reached', () => {
    expect(percent(0.799)).toBe('79%')
    expect(percent(0.7)).toBe('70%')
    expect(percent(null)).toBe('—')
  })

  it('words totals and catalog lines', () => {
    expect(totalFigure({ value: 200, target: 1200, unit: 'min' })).toBe('3h 20m of 20h')
    expect(totalFigure({ value: 600, target: 1000, unit: 'reps' })).toBe('600 of 1,000 reps')
    expect(catalogTotalLine({ target: 1200, unit: 'min' })).toBe('20h of sessions')
    expect(
      catalogHabitLine({
        key: 'wake',
        name: 'Up before 7:00',
        frequency: 'every_day',
        check: 'data',
        times: null,
        weekdays: null,
        source: 'wake_time',
        threshold: 'before',
        value: 420,
        time_of_day: 'morning',
      }),
    ).toBe('Every day · Wake time before 07:00')
  })

  it('shows running challenges on Home, and finished ones for a few days', () => {
    const view: ChallengesView = {
      as_of: '2026-11-10',
      challenges: [
        challenge({ id: 1 }),
        challenge({ id: 2, state: 'finished', ends_on: '2026-11-08' }),
        challenge({ id: 3, state: 'finished', ends_on: '2026-11-01' }),
        challenge({ id: 4, state: 'upcoming' }),
        challenge({ id: 5, state: 'abandoned' }),
      ],
    }
    expect(homeChallenges(view).map((item) => item.id)).toEqual([1, 2])
  })

  it('checks tiers you type', () => {
    expect(parseTiers(['80', '90', '100', ''])).toEqual({ tiers: [80, 90, 100] })
    expect(parseTiers([''])).toHaveProperty('error')
    expect(parseTiers(['90', '80'])).toHaveProperty('error')
    expect(parseTiers(['101'])).toHaveProperty('error')
  })

  it('finds the last day of a window', () => {
    expect(lastDay('2026-11-02', 7)).toBe('2026-11-08')
    expect(lastDay('2026-12-30', 3)).toBe('2027-01-01')
  })
})
