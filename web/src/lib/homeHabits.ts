/**
 * Which habits show as tiles on Home: up to six, chosen from the Habits card and kept on this
 * device. Until you choose, the ones flagged Priority come first, then the rest in their order.
 */

import type { HabitSpanRow } from '@/lib/api'
import { priorityFirst } from '@/lib/habitFlags'

export const HOME_HABITS = 6
export const HOME_HABITS_STORAGE_KEY = 'atlas-home-habits'

/** The slugs you chose, in the order you chose them; null until you do. */
export function readHomeHabits(): string[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HOME_HABITS_STORAGE_KEY) ?? 'null')
    if (!Array.isArray(value)) return null
    return value.filter((slug): slug is string => typeof slug === 'string').slice(0, HOME_HABITS)
  } catch {
    return null
  }
}

export function saveHomeHabits(slugs: string[]): void {
  try {
    localStorage.setItem(HOME_HABITS_STORAGE_KEY, JSON.stringify(slugs))
  } catch {
    // private mode / disabled storage
  }
}

/** The habits Home shows, in the Habits page's order. One you chose and later archived is skipped. */
export function homeHabits(rows: HabitSpanRow[], chosen: string[] | null): HabitSpanRow[] {
  const ordered = priorityFirst(rows)
  if (chosen === null) return ordered.slice(0, HOME_HABITS)
  return ordered.filter((row) => chosen.includes(row.habit.slug))
}

/** Adds a habit to Home or takes it off. With six already there, adding changes nothing. */
export function toggleHomeHabit(shown: string[], slug: string): string[] {
  if (shown.includes(slug)) return shown.filter((other) => other !== slug)
  return shown.length >= HOME_HABITS ? shown : [...shown, slug]
}
