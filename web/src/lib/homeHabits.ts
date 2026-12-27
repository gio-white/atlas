/**
 * Which habits show as tiles on Home: up to eight, chosen from the Habits card and kept on this
 * device. Until you choose, the ones flagged Priority come first, then the rest in their order.
 */

import type { HabitSpanRow } from '@/lib/api'
import { readStored, writeStored } from '@/lib/devicePreference'
import { priorityFirst } from '@/lib/habitFlags'

export const HOME_HABITS = 8
/** Below xl, a phone included, there is room for three by two. */
export const NARROW_HABITS = 6
export const HOME_HABITS_STORAGE_KEY = 'atlas-home-habits'

/** The slugs you chose, in the order you chose them; null until you do. */
export function readHomeHabits(): string[] | null {
  try {
    const value: unknown = JSON.parse(readStored(HOME_HABITS_STORAGE_KEY) ?? 'null')
    if (!Array.isArray(value)) return null
    return value.filter((slug): slug is string => typeof slug === 'string').slice(0, HOME_HABITS)
  } catch {
    return null
  }
}

export function saveHomeHabits(slugs: string[]): void {
  writeStored(HOME_HABITS_STORAGE_KEY, JSON.stringify(slugs))
}

/** The habits Home shows, in the Habits page's order. One you chose and later archived is skipped. */
export function homeHabits(rows: HabitSpanRow[], chosen: string[] | null): HabitSpanRow[] {
  const ordered = priorityFirst(rows)
  if (chosen === null) return ordered.slice(0, HOME_HABITS)
  return ordered.filter((row) => chosen.includes(row.habit.slug))
}

export type HomeTiles = {
  rows: HabitSpanRow[]
  /** Habits that are not among them, when the last tile leads to the Habits page; else 0. */
  more: number
  /** Three by two, or four by two once there are more than six tiles. */
  columns: 3 | 4
}

/** The tiles for `slots` places. The habits you chose are all you see while they fit; otherwise the
 * last place is a link to the rest. */
export function homeTiles(
  rows: HabitSpanRow[],
  chosen: string[] | null,
  slots: number = HOME_HABITS,
): HomeTiles {
  const shown = homeHabits(rows, chosen)
  const over = shown.length > slots || (chosen === null && rows.length > slots)
  const tiles = over ? shown.slice(0, slots - 1) : shown
  return {
    rows: tiles,
    more: over ? rows.length - tiles.length : 0,
    columns: tiles.length + (over ? 1 : 0) > 6 ? 4 : 3,
  }
}

/** Adds a habit to Home or takes it off. With eight already there, adding changes nothing. */
export function toggleHomeHabit(shown: string[], slug: string): string[] {
  if (shown.includes(slug)) return shown.filter((other) => other !== slug)
  return shown.length >= HOME_HABITS ? shown : [...shown, slug]
}
