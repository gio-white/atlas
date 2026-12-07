import type {
  HabitDayStatus,
  HabitKept,
  HabitPace,
  HabitsWeek,
  HabitsWeekRow,
  HabitWeekKept,
  HabitWeekTarget,
} from './api'
import { streakFigure } from './habits'

/** The query parameter that narrows the Habits page to one habit. */
export const HABIT_FILTER_PARAM = 'habit'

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
export function targetFigure(target: HabitWeekTarget): string {
  return `${target.done}/${target.target}`
}

/** "this week", or "this month" for a monthly habit (its target is the month's). */
export function targetPeriodWord(target: HabitWeekTarget): string {
  return target.period === 'month' ? 'this month' : 'this week'
}

/** A one-line reading of the pace for screen readers and tooltips. */
export function paceSentence(target: HabitWeekTarget): string {
  const base = `${target.done} of ${target.target} ${targetPeriodWord(target)}`
  if (target.pace === 'kept') return `${base}, kept`
  if (target.pace === 'missed') return `${base}, missed`
  const left = `${target.left} ${target.left === 1 ? 'day' : 'days'} left`
  return `${base}, ${PACE_LABEL[target.pace].toLowerCase()}, ${left}`
}

/** A share as a whole percentage, "—" when nothing was judged. */
export function percent(share: number | null): string {
  return share === null ? '—' : `${Math.round(share * 100)}%`
}

/** The change from last week in percentage points, null when either week has no figure. */
export function shareDelta(now: HabitKept, before: HabitKept): number | null {
  if (now.share === null || before.share === null) return null
  return Math.round(now.share * 100) - Math.round(before.share * 100)
}

/** One day under the calendar: its share done, or the habit's own status when filtered. */
export type StatsDay = { day: string; share: number | null; status: HabitDayStatus | null }

export type HabitsStats = {
  /** The habit the figures are for; null for every active habit together. */
  row: HabitsWeekRow | null
  kept: HabitKept
  keptLastWeek: HabitKept
  delta: number | null
  checkIns: { done: number; target: number; left: number }
  /** All habits: how many are kept or on track, of those with a target this week. */
  onTrack: { count: number; of: number } | null
  /** All habits: the longest current streak and whose it is; one habit: its current streak. */
  streak: { figure: string; note: string } | null
  bestStreak: string | null
  fourWeeks: HabitKept
  days: StatsDay[]
  trend: HabitWeekKept[]
}

/**
 * The figures under the calendar. Without a filter they are across every active habit (Habits
 * kept, summed check-ins, how many are on track, the longest streak, each day's share, and the
 * last 8 weeks); with one habit, the same figures for that habit alone.
 */
export function habitsStats(view: HabitsWeek, slug: string | null): HabitsStats {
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
      keptLastWeek: row.kept_last_week,
      delta: shareDelta(row.kept, row.kept_last_week),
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
  const top = view.rows.reduce<HabitsWeekRow | null>(
    (best, item) => (best === null || item.streak.count > best.streak.count ? item : best),
    null,
  )
  return {
    row: null,
    kept: view.kept,
    keptLastWeek: view.kept_last_week,
    delta: shareDelta(view.kept, view.kept_last_week),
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
