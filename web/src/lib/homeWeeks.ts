import { addDays, weekDays, weekStart } from '@/lib/timeBlocks'

/**
 * The Day / Week view of Home's Sleep and Screen time cards. Week view rolls the daily figures
 * the API already returns into calendar weeks (Monday to Sunday) for display: a week's figure is
 * the mean of the days in it that have data, so a missing night or an unlogged day never counts
 * as zero.
 */
export type CardView = 'day' | 'week'

/** Weeks the Week view draws as bars, oldest first, ending with the As of day's week. */
export const WEEKS_SHOWN = 5

/** The Mondays of the `count` weeks ending with the week that holds `asOf`, oldest first. */
export function recentWeeks(asOf: string, count = WEEKS_SHOWN): string[] {
  const monday = weekStart(asOf)
  return Array.from({ length: count }, (_, index) => addDays(monday, (index - count + 1) * 7))
}

/** Days from the first Monday of the Week view to `asOf`, inclusive: what the cards must load. */
export function daysToLoad(asOf: string, weeks = WEEKS_SHOWN): number {
  const first = recentWeeks(asOf, weeks)[0]
  let days = 1
  for (let day = first; day !== asOf; day = addDays(day, 1)) days += 1
  return days
}

/**
 * The mean of each named part over the days of the week starting at `monday` that have data (no
 * later than `asOf`), and how many such days there were. Null when no day has data.
 */
export function weekAverage<K extends string>(
  monday: string,
  asOf: string,
  valueOn: (day: string) => Record<K, number> | null,
): { days: number; average: Record<K, number> } | null {
  const values = weekDays(monday)
    .filter((day) => day <= asOf)
    .map(valueOn)
    .filter((value): value is Record<K, number> => value !== null)
  if (values.length === 0) return null
  const average = {} as Record<K, number>
  for (const key of Object.keys(values[0]) as K[]) {
    average[key] = values.reduce((sum, value) => sum + value[key], 0) / values.length
  }
  return { days: values.length, average }
}

/** "9–15 Nov" or "30 Nov–6 Dec": a week's span, short enough for a bar label. */
export function weekSpanLabel(monday: string): string {
  const sunday = addDays(monday, 6)
  const [first, last] = [monday, sunday].map((day) => {
    const [year, month, date] = day.split('-').map(Number)
    return new Date(year, month - 1, date)
  })
  const lastLabel = last.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  if (first.getMonth() === last.getMonth()) return `${first.getDate()}–${lastLabel}`
  const firstLabel = first.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `${firstLabel}–${lastLabel}`
}

const STORAGE_PREFIX = 'atlas.home.view.'

/** The view a card was last left on (Day when never chosen or storage is unavailable). */
export function readCardView(card: string): CardView {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + card) === 'week' ? 'week' : 'day'
  } catch {
    return 'day'
  }
}

export function saveCardView(card: string, view: CardView): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + card, view)
  } catch {
    // Storage can be full or blocked; the toggle still works for this visit.
  }
}

/** A week's span on two short lines, for a narrow bar: "23–29" over "Nov", "30–6" over "Nov–Dec". */
export function weekSpanLines(monday: string): { days: string; months: string } {
  const sunday = addDays(monday, 6)
  const [first, last] = [monday, sunday].map((day) => {
    const [year, month, date] = day.split('-').map(Number)
    return new Date(year, month - 1, date)
  })
  const month = (date: Date) => date.toLocaleDateString('en-GB', { month: 'short' })
  return {
    days: `${first.getDate()}–${last.getDate()}`,
    months: first.getMonth() === last.getMonth() ? month(first) : `${month(first)}–${month(last)}`,
  }
}
