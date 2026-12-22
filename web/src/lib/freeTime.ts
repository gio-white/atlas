// Free time on the Plan: the gaps between your sessions and the calendar events you show, within
// the hours you plan in. Used to light up the times a task fits and to offer the next one. Only a
// suggestion: any time can still be chosen.

import { addDays, clockMinutes, dayPlacement, localToUtc, utcToLocal } from '@/lib/timeBlocks'

export type Busy = { start_at: string; end_at: string }
/** Hours of the day sessions are suggested in, in minutes from midnight. */
export type PlanHours = { from: number; to: number }
/** A free gap in one local day, in minutes from midnight. */
export type Gap = { date: string; start: number; end: number }

export const DEFAULT_HOURS: PlanHours = { from: 8 * 60, to: 21 * 60 }
export const HOURS_KEY = 'atlas.plan.hours'
/** How far ahead the next free time is looked for. */
export const SEARCH_DAYS = 14
const STEP = 15

/** The free gaps of one local day, none of them in the past. */
export function dayGaps(date: string, busy: Busy[], hours: PlanHours, now: Date): Gap[] {
  const today = utcToLocal(now.toISOString()).date
  if (date < today) return []
  const soonest =
    date === today ? Math.ceil((clockMinutes(now.toISOString()) + 1) / STEP) * STEP : 0
  const taken = busy
    .map((item) => dayPlacement(item.start_at, item.end_at, date))
    .filter((place) => place !== null)
    .map((place) => ({ start: place.top, end: place.top + place.height }))
    .sort((a, b) => a.start - b.start)
  const gaps: Gap[] = []
  let at = Math.max(hours.from, soonest)
  for (const { start, end } of taken) {
    if (Math.min(start, hours.to) - at >= STEP) {
      gaps.push({ date, start: at, end: Math.min(start, hours.to) })
    }
    at = Math.max(at, Math.ceil(end / STEP) * STEP)
  }
  if (hours.to - at >= STEP) gaps.push({ date, start: at, end: hours.to })
  return gaps
}

/** The first gap from today that holds `minutes`, or null when the next two weeks are full. */
export function nextFree(
  minutes: number,
  busy: Busy[],
  hours: PlanHours,
  now: Date,
): { date: string; minutes: number } | null {
  const today = utcToLocal(now.toISOString()).date
  for (let offset = 0; offset < SEARCH_DAYS; offset += 1) {
    const date = addDays(today, offset)
    const gap = dayGaps(date, busy, hours, now).find((item) => item.end - item.start >= minutes)
    if (gap !== undefined) return { date, minutes: gap.start }
  }
  return null
}

/** The range `nextFree` needs to know about, in UTC. */
export function searchRange(today: string): { start: string; end: string } {
  return {
    start: localToUtc(today, '00:00'),
    end: localToUtc(addDays(today, SEARCH_DAYS), '00:00'),
  }
}

export function readHours(): PlanHours {
  try {
    const [from, to] = (window.localStorage.getItem(HOURS_KEY) ?? '').split('-').map(Number)
    if (from >= 0 && to <= 24 * 60 && to - from >= 60) return { from, to }
  } catch {
    // Private mode: use the default.
  }
  return DEFAULT_HOURS
}

export function saveHours(hours: PlanHours): void {
  try {
    window.localStorage.setItem(HOURS_KEY, `${hours.from}-${hours.to}`)
  } catch {
    // Private mode: the choice lasts until reload.
  }
}
