// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import type { HabitSpanRow } from '@/lib/api'
import {
  HOME_HABITS_STORAGE_KEY,
  homeHabits,
  readHomeHabits,
  saveHomeHabits,
  toggleHomeHabit,
} from './homeHabits'

const row = (slug: string, flag: string | null = null) =>
  ({ habit: { slug, flag } }) as unknown as HabitSpanRow
const slugs = (rows: HabitSpanRow[]) => rows.map((item) => item.habit.slug)
const EIGHT = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((slug) => row(slug))

beforeEach(() => localStorage.clear())

describe('homeHabits', () => {
  it('shows the first six until you choose, priority habits first', () => {
    expect(slugs(homeHabits(EIGHT, null))).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(slugs(homeHabits([...EIGHT, row('z', 'priority')], null))[0]).toBe('z')
  })

  it('shows the chosen ones in the page’s order, skipping one that is gone', () => {
    expect(slugs(homeHabits(EIGHT, ['g', 'gone', 'b']))).toEqual(['b', 'g'])
    expect(homeHabits(EIGHT, [])).toEqual([])
  })
})

describe('toggleHomeHabit', () => {
  it('adds and takes off, and never goes past six', () => {
    expect(toggleHomeHabit(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleHomeHabit(['a', 'b'], 'a')).toEqual(['b'])
    const six = ['a', 'b', 'c', 'd', 'e', 'f']
    expect(toggleHomeHabit(six, 'g')).toEqual(six)
  })
})

describe('the choice kept on this device', () => {
  it('comes back as saved, and is null when missing or broken', () => {
    expect(readHomeHabits()).toBeNull()
    saveHomeHabits(['a', 'b'])
    expect(readHomeHabits()).toEqual(['a', 'b'])
    localStorage.setItem(HOME_HABITS_STORAGE_KEY, '{oops')
    expect(readHomeHabits()).toBeNull()
  })
})
