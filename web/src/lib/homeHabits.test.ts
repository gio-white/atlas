// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import type { HabitSpanRow } from '@/lib/api'
import {
  HOME_HABITS_STORAGE_KEY,
  homeHabits,
  homeTiles,
  NARROW_HABITS,
  readHomeHabits,
  saveHomeHabits,
  toggleHomeHabit,
} from './homeHabits'

const row = (slug: string, flag: string | null = null) =>
  ({ habit: { slug, flag } }) as unknown as HabitSpanRow
const slugs = (rows: HabitSpanRow[]) => rows.map((item) => item.habit.slug)
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const EIGHT = LETTERS.map((slug) => row(slug))
const TEN = [...EIGHT, row('i'), row('j')]

beforeEach(() => localStorage.clear())

describe('homeHabits', () => {
  it('shows the first eight until you choose, priority habits first', () => {
    expect(slugs(homeHabits(TEN, null))).toEqual(LETTERS)
    expect(slugs(homeHabits([...EIGHT, row('z', 'priority')], null))[0]).toBe('z')
  })

  it('shows the chosen ones in the page’s order, skipping one that is gone', () => {
    expect(slugs(homeHabits(EIGHT, ['g', 'gone', 'b']))).toEqual(['b', 'g'])
    expect(homeHabits(EIGHT, [])).toEqual([])
  })
})

describe('homeTiles', () => {
  it('is three by two up to six habits, and four by two up to eight', () => {
    expect(homeTiles(EIGHT.slice(0, 6), null)).toMatchObject({ more: 0, columns: 3 })
    expect(homeTiles(EIGHT.slice(0, 7), null)).toMatchObject({ more: 0, columns: 4 })
    expect(homeTiles(EIGHT, null)).toMatchObject({ rows: EIGHT, more: 0, columns: 4 })
  })

  it('gives the last place to a link when there are more', () => {
    const wide = homeTiles(TEN, null)
    expect(slugs(wide.rows)).toEqual(LETTERS.slice(0, 7))
    expect(wide).toMatchObject({ more: 3, columns: 4 })
    const phone = homeTiles(TEN, null, NARROW_HABITS)
    expect(slugs(phone.rows)).toEqual(LETTERS.slice(0, 5))
    expect(phone).toMatchObject({ more: 5, columns: 3 })
  })

  it('shows only the ones you chose while they fit', () => {
    expect(homeTiles(TEN, ['a', 'c'])).toMatchObject({ more: 0, columns: 3 })
    expect(homeTiles(TEN, LETTERS)).toMatchObject({ rows: EIGHT, more: 0 })
    expect(homeTiles(TEN, LETTERS, NARROW_HABITS)).toMatchObject({ more: 5 })
  })
})

describe('toggleHomeHabit', () => {
  it('adds and takes off, and never goes past eight', () => {
    expect(toggleHomeHabit(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleHomeHabit(['a', 'b'], 'a')).toEqual(['b'])
    expect(toggleHomeHabit(LETTERS, 'i')).toEqual(LETTERS)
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
