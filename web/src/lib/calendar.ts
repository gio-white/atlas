import type { DayFigures } from '@/lib/api'
import { parseIsoDate, shortDay } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { countLabel } from '@/lib/quests'
import { addDays } from '@/lib/timeBlocks'

/**
 * The large calendar (docs/domain/calendar-view.md): months as ISO days, and the heat map's measures,
 * each with fixed steps, so a colour means the same in every month. Pure functions; the numbers
 * come from `GET /views/days`.
 */

/** Monday first, for column headings. */
export const WEEKDAYS = [
  { id: 'mon', letter: 'M', short: 'Mon' },
  { id: 'tue', letter: 'T', short: 'Tue' },
  { id: 'wed', letter: 'W', short: 'Wed' },
  { id: 'thu', letter: 'T', short: 'Thu' },
  { id: 'fri', letter: 'F', short: 'Fri' },
  { id: 'sat', letter: 'S', short: 'Sat' },
  { id: 'sun', letter: 'S', short: 'Sun' },
]

export type CalendarView = 'month' | 'year'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** "2026-12", the month a day is in. */
export function monthOf(day: string): string {
  return day.slice(0, 7)
}

export function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split('-').map(Number)
  const date = new Date(year, number - 1 + delta, 1)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

/** The same day `delta` months away, or that month's last day when it is shorter. */
export function sameDayInMonth(day: string, month: string): string {
  return `${month}-${pad(Math.min(Number(day.slice(8)), daysInMonth(month)))}`
}

const KEY_DAYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
}

/**
 * The day a key moves to: arrows by a day or a week, Page Up and Page Down to the month before or
 * after the one shown. Null for any other key.
 */
export function stepDay(key: string, day: string, month: string): string | null {
  if (key === 'PageUp') return sameDayInMonth(day, shiftMonth(month, -1))
  if (key === 'PageDown') return sameDayInMonth(day, shiftMonth(month, 1))
  const days = KEY_DAYS[key]
  return days === undefined ? null : addDays(day, days)
}

function daysInMonth(month: string): number {
  const [year, number] = month.split('-').map(Number)
  return new Date(year, number, 0).getDate()
}

/** The 42 days a month is drawn on: six Monday-first weeks, so every month has one height. */
export function monthDays(month: string): string[] {
  const first = `${month}-01`
  const lead = (parseIsoDate(first).getDay() + 6) % 7
  const start = addDays(first, -lead)
  return Array.from({ length: 42 }, (_, index) => addDays(start, index))
}

/** The months of a year, "2026-01" to "2026-12". */
export function yearMonths(year: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1)}`)
}

export function monthTitle(month: string): string {
  return parseIsoDate(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

export function monthName(month: string): string {
  return parseIsoDate(`${month}-01`).toLocaleDateString('en-GB', { month: 'long' })
}

/**
 * The days to read for a view: a month with the months beside it, so the next step shows at once;
 * or a whole year.
 */
export function daysToLoad(view: CalendarView, month: string): { start: string; end: string } {
  if (view === 'year') {
    const year = month.slice(0, 4)
    return { start: `${year}-01-01`, end: `${year}-12-31` }
  }
  return { start: monthDays(shiftMonth(month, -1))[0], end: monthDays(shiftMonth(month, 1))[41] }
}

/** "Today", "Yesterday", "Tomorrow", "In 3 days", "12 days ago". */
export function relativeDay(day: string, today: string): string {
  const days = Math.round((parseIsoDate(day).getTime() - parseIsoDate(today).getTime()) / 864e5)
  if (days === 0) return 'Today'
  if (days === -1) return 'Yesterday'
  if (days === 1) return 'Tomorrow'
  return days < 0 ? `${-days} days ago` : `In ${days} days`
}

// --- The heat map -----------------------------------------------------------------------------

export type HeatMeasure = 'habits' | 'sleep' | 'screen' | 'sessions' | 'tasks'
export type HeatChoice = 'off' | HeatMeasure

type Measure = {
  /** The day's number, or null when the day has none to show. */
  read: (day: DayFigures) => number | null
  /** Where steps 2 to 5 start; anything above zero is at least step 1. */
  steps: [number, number, number, number]
  /** The five steps in words, for the legend. */
  legend: [string, string, string, string, string]
  /** The day's number in a cell. */
  short: (day: DayFigures) => string
  /** The same in words, for the line under the calendar and screen readers. */
  long: (day: DayFigures) => string
}

export function screenMinutes(day: DayFigures): number {
  return day.screen_good + day.screen_neutral + day.screen_bad
}

/** Zero reads as "nothing that day" for these, so an empty day stays uncoloured and unlabelled. */
function some(value: number): number | null {
  return value > 0 ? value : null
}

export const MEASURES: Record<HeatMeasure, Measure> = {
  habits: {
    read: (day) => (day.habits_total === 0 ? null : day.habits_done / day.habits_total),
    steps: [0.25, 0.5, 0.75, 1],
    legend: ['<25%', '25%', '50%', '75%', 'All'],
    short: (day) => `${day.habits_done}/${day.habits_total}`,
    long: (day) => `${day.habits_done} of ${countLabel(day.habits_total, 'habit')} done`,
  },
  sleep: {
    read: (day) => day.sleep_minutes,
    steps: [300, 360, 420, 480],
    legend: ['<5h', '5h', '6h', '7h', '8h+'],
    short: (day) => formatMinutes(day.sleep_minutes),
    long: (day) => `${formatMinutes(day.sleep_minutes)} asleep`,
  },
  screen: {
    read: (day) => some(screenMinutes(day)),
    steps: [60, 120, 180, 240],
    legend: ['<1h', '1h', '2h', '3h', '4h+'],
    short: (day) => formatMinutes(screenMinutes(day)),
    long: (day) => `${formatMinutes(screenMinutes(day))} of screen time`,
  },
  sessions: {
    read: (day) => some(day.session_minutes),
    steps: [60, 120, 180, 240],
    legend: ['<1h', '1h', '2h', '3h', '4h+'],
    short: (day) => formatMinutes(day.session_minutes),
    long: (day) =>
      `${formatMinutes(day.session_minutes)} in ${countLabel(day.sessions_kept, 'session')}`,
  },
  tasks: {
    read: (day) => some(day.tasks_completed),
    steps: [2, 3, 4, 5],
    legend: ['1', '2', '3', '4', '5+'],
    short: (day) => String(day.tasks_completed),
    long: (day) => `${countLabel(day.tasks_completed, 'task')} done`,
  },
}

export const HEAT_CHOICES: { id: HeatChoice; label: string; short?: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'habits', label: 'Habits' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'screen', label: 'Screen time', short: 'Screen' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'tasks', label: 'Tasks' },
]

/** 1 (least) to 5 (most); 0 for a day that counted but reached nothing (no habit done); null for
 * a day with nothing to show. */
export function heatLevel(measure: HeatMeasure, day: DayFigures | undefined): number | null {
  if (day === undefined) return null
  const { read, steps } = MEASURES[measure]
  const value = read(day)
  if (value === null) return null
  if (value <= 0) return 0
  return 1 + steps.filter((step) => value >= step).length
}

/** The shown days in one line: "6h 58m asleep on average, over 24 nights". */
export function heatSummary(measure: HeatMeasure, days: DayFigures[]): string {
  const { read } = MEASURES[measure]
  const counted = days.filter((day) => read(day) !== null)
  const sum = (value: (day: DayFigures) => number) =>
    counted.reduce((total, day) => total + value(day), 0)
  if (counted.length === 0) return 'Nothing recorded here yet.'
  const count = counted.length
  switch (measure) {
    case 'habits': {
      const share = sum((day) => day.habits_done) / sum((day) => day.habits_total)
      return `${Math.round(share * 100)}% of habits done, over ${countLabel(count, 'day')}`
    }
    case 'sleep':
      return `${formatMinutes(sum((day) => day.sleep_minutes ?? 0) / count)} asleep on average, over ${countLabel(count, 'night')}`
    case 'screen':
      return `${formatMinutes(sum(screenMinutes) / count)} of screen time a day, over ${countLabel(count, 'day')}`
    case 'sessions':
      return `${formatMinutes(sum((day) => day.session_minutes))} in ${countLabel(
        sum((day) => day.sessions_kept),
        'session',
      )}`
    case 'tasks':
      return `${countLabel(
        sum((day) => day.tasks_completed),
        'task',
      )} done, on ${countLabel(count, 'day')}`
  }
}

/** The line under a coloured calendar: the day pointed at ("Mon 21 Dec: 7h 12m asleep"), else the
 * shown days summed up. */
export function heatReading(
  measure: HeatMeasure,
  day: DayFigures | undefined,
  shown: DayFigures[],
): string {
  if (day === undefined) return heatSummary(measure, shown)
  const value = heatLevel(measure, day) === null ? 'nothing recorded' : MEASURES[measure].long(day)
  return `${shortDay(day.day)}: ${value}`
}

/** The heat map last chosen, kept on this device. */
export const HEAT_STORAGE_KEY = 'atlas-calendar-heat'

export function readHeatChoice(): HeatChoice {
  try {
    const stored = window.localStorage.getItem(HEAT_STORAGE_KEY)
    return HEAT_CHOICES.find((choice) => choice.id === stored)?.id ?? 'off'
  } catch {
    return 'off'
  }
}

export function persistHeatChoice(choice: HeatChoice): void {
  try {
    window.localStorage.setItem(HEAT_STORAGE_KEY, choice)
  } catch {
    // Private windows can refuse storage; the choice then lasts until the calendar closes.
  }
}
