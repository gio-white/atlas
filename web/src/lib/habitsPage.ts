import type {
  HabitDayStatus,
  HabitKept,
  HabitPace,
  HabitSpan,
  HabitSpanKept,
  HabitSpanRow,
  HabitsSpanView,
  HabitTarget,
} from './api'
import { parseIsoDate } from './dates'
import { streakFigure } from './habits'
import { addDays, weekStart } from './timeBlocks'

/** The query parameter that narrows the Habits page to one habit. */
export const HABIT_FILTER_PARAM = 'habit'

/** The query parameter for the Habits page's Week / Month switch; absent means Week. */
export const HABIT_SPAN_PARAM = 'view'

export function parseSpan(value: string | null): HabitSpan {
  return value === 'month' ? 'month' : 'week'
}

export const SPAN_WORD: Record<HabitSpan, { this: string; last: string; label: string }> = {
  week: { this: 'This week', last: 'last week', label: 'Week' },
  month: { this: 'This month', last: 'last month', label: 'Month' },
}

/** The first day of the month holding `day`. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`
}

/**
 * ‹ › for a month: the last day of the month before (judged whole), and of the month after,
 * null when that is the month holding today (no `?on=`), undefined when there is none yet.
 */
export function monthSteps(
  first: string,
  today: string,
): { previous: string | null; next: string | null | undefined } {
  const previous = addDays(first, -1)
  const thisMonth = monthStart(today)
  if (first >= thisMonth) return { previous, next: undefined }
  const nextFirst = monthStart(addDays(first, 32))
  const nextLast = addDays(monthStart(addDays(nextFirst, 32)), -1)
  return { previous, next: nextFirst === thisMonth ? null : nextLast }
}

/** Each day's week within the span, counted from 0, so weeks can be told apart by tint. */
export function weekBands(days: string[]): number[] {
  if (days.length === 0) return []
  const first = weekStart(days[0])
  return days.map((day) =>
    Math.round((parseIsoDate(weekStart(day)).getTime() - parseIsoDate(first).getTime()) / 6048e5),
  )
}

/** ISO week number of a day, for the month's week labels ("W49"). */
export function isoWeek(day: string): number {
  const date = parseIsoDate(day)
  const thursday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + 3 - ((date.getDay() + 6) % 7),
  )
  const firstThursday = new Date(thursday.getFullYear(), 0, 4)
  return (
    1 +
    Math.round(
      ((thursday.getTime() - firstThursday.getTime()) / 864e5 -
        3 +
        ((firstThursday.getDay() + 6) % 7)) /
        7,
    )
  )
}

export const PACE_LABEL: Record<HabitPace, string> = {
  kept: 'Kept',
  on_track: 'On track',
  behind: 'Behind',
  missed: 'Missed',
}

/**
 * How a day's bar is filled on the calendar. Done is the success green; In progress fills the
 * accent to its share; Open is today still to do (an accent outline); Missed a soft red; Waiting
 * a grey hatch; Frozen an icy blue; Blank (a weekly or monthly habit's day without a tick) a
 * faint fill; Scheduled (upcoming) an outline; Off (not scheduled) a thin dash.
 */
export type BarTone =
  | 'done'
  | 'partial'
  | 'open'
  | 'missed'
  | 'waiting'
  | 'frozen'
  | 'blank'
  | 'scheduled'
  | 'off'

export const BAR_TONE: Record<HabitDayStatus, BarTone> = {
  done: 'done',
  in_progress: 'partial',
  open: 'open',
  not_done: 'missed',
  waiting: 'waiting',
  frozen: 'frozen',
  blank: 'blank',
  upcoming: 'scheduled',
  not_scheduled: 'off',
}

/** The legend under the calendar, in reading order. */
export const BAR_LEGEND: { tone: BarTone; label: string }[] = [
  { tone: 'done', label: 'Done' },
  { tone: 'partial', label: 'In progress' },
  { tone: 'open', label: 'To do today' },
  { tone: 'missed', label: 'Missed' },
  { tone: 'waiting', label: 'Waiting for data' },
  { tone: 'frozen', label: 'Frozen' },
  { tone: 'scheduled', label: 'Scheduled' },
  { tone: 'off', label: 'Not scheduled' },
]

/** "4/7"; the target's own figure. */
export function targetFigure(target: HabitTarget): string {
  return `${target.done}/${target.target}`
}

/** "this week", or "this month" in the Month view or for a monthly habit (its target is the
 * month's). */
export function targetPeriodWord(target: HabitTarget, span: HabitSpan = 'week'): string {
  return span === 'month' || target.period === 'month' ? 'this month' : 'this week'
}

/** A one-line reading of the pace for screen readers and tooltips. */
export function paceSentence(target: HabitTarget, span: HabitSpan = 'week'): string {
  const base = `${target.done} of ${target.target} ${targetPeriodWord(target, span)}`
  if (target.pace === 'kept') return `${base}, kept`
  if (target.pace === 'missed') return `${base}, missed`
  const left = `${target.left} ${target.left === 1 ? 'day' : 'days'} left`
  return `${base}, ${PACE_LABEL[target.pace].toLowerCase()}, ${left}`
}

/** A share as a whole percentage, "—" when nothing was judged. */
export function percent(share: number | null): string {
  return share === null ? '—' : `${Math.round(share * 100)}%`
}

/** The change from the week or month before in points, null when either has no figure. */
export function shareDelta(now: HabitKept, before: HabitKept): number | null {
  if (now.share === null || before.share === null) return null
  return Math.round(now.share * 100) - Math.round(before.share * 100)
}

/** One day under the calendar: its share done, or the habit's own status when filtered. */
export type StatsDay = { day: string; share: number | null; status: HabitDayStatus | null }

export type HabitsStats = {
  /** The habit the figures are for; null for every active habit together. */
  row: HabitSpanRow | null
  kept: HabitKept
  keptPrevious: HabitKept
  delta: number | null
  checkIns: { done: number; target: number; left: number }
  /** All habits: how many are kept or on track, of those with a target this week. */
  onTrack: { count: number; of: number } | null
  /** All habits: the longest current streak and whose it is; one habit: its current streak. */
  streak: { figure: string; note: string } | null
  bestStreak: string | null
  fourWeeks: HabitKept
  days: StatsDay[]
  trend: HabitSpanKept[]
}

/**
 * The figures under the calendar. Without a filter they are across every active habit (Habits
 * kept, summed check-ins, how many are on track, the longest streak, each day's share, and the
 * last 8 weeks); with one habit, the same figures for that habit alone.
 */
export function habitsStats(view: HabitsSpanView, slug: string | null): HabitsStats {
  const row = slug === null ? null : (view.rows.find((item) => item.habit.slug === slug) ?? null)
  const rows = row === null ? view.rows : [row]
  const targets = rows.flatMap((item) => (item.target === null ? [] : [item.target]))
  const checkIns = {
    done: targets.reduce((sum, target) => sum + target.done, 0),
    target: targets.reduce((sum, target) => sum + target.target, 0),
    left: targets.reduce((sum, target) => sum + target.left, 0),
  }
  if (row !== null) {
    return {
      row,
      kept: row.kept,
      keptPrevious: row.kept_previous,
      delta: shareDelta(row.kept, row.kept_previous),
      checkIns,
      onTrack: null,
      streak: {
        figure: streakFigure(row.streak.count, row.streak.period),
        note: 'Current streak',
      },
      bestStreak: streakFigure(row.best_streak, row.streak.period),
      fourWeeks: row.kept_last_4_weeks,
      days: row.days.map((result) => ({
        day: result.day,
        share: result.status === 'done' ? 1 : null,
        status: result.status,
      })),
      trend: row.trend,
    }
  }
  const top = view.rows.reduce<HabitSpanRow | null>(
    (best, item) => (best === null || item.streak.count > best.streak.count ? item : best),
    null,
  )
  return {
    row: null,
    kept: view.kept,
    keptPrevious: view.kept_previous,
    delta: shareDelta(view.kept, view.kept_previous),
    checkIns,
    onTrack: {
      count: targets.filter((target) => target.pace === 'kept' || target.pace === 'on_track')
        .length,
      of: targets.length,
    },
    streak:
      top === null || top.streak.count === 0
        ? null
        : { figure: streakFigure(top.streak.count, top.streak.period), note: top.habit.name },
    bestStreak: null,
    fourWeeks: view.kept_last_4_weeks,
    days: view.days.map((count) => ({
      day: count.day,
      share: count.total === 0 ? null : count.done / count.total,
      status: null,
    })),
    trend: view.trend,
  }
}
