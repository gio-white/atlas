import type {
  HabitDayResult,
  HabitDayStatus,
  HabitDetail,
  HabitFrequency,
  HabitNote,
  HabitRule,
  HabitSpanKept,
  HabitTarget,
} from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
import { timerLinkFor } from '@/lib/focus'

/**
 * The Habits matrix (docs/domain/habits.md, Screens): what each day node looks like, the
 * target ring, drag-to-paint, and the detail drawer's heatmap and sparkline. Pure functions;
 * every figure comes from the server (streaks, targets, Habits kept), the matrix only draws it.
 */

/** How a day node looks. `done` is a lit peach pill with a check; `missed` a muted pill; `open`
 * today or another day you can still answer; `scheduled` a day still to come; `off` a day the
 * rule asks nothing; `partial` a data habit on its way; `waiting` data still coming in. */
export type NodeLook =
  | 'done'
  | 'missed'
  | 'open'
  | 'scheduled'
  | 'off'
  | 'partial'
  | 'waiting'
  | 'frozen'

export const NODE_LOOK: Record<HabitDayStatus, NodeLook> = {
  done: 'done',
  not_done: 'missed',
  blank: 'missed',
  open: 'open',
  in_progress: 'partial',
  waiting: 'waiting',
  frozen: 'frozen',
  upcoming: 'scheduled',
  not_scheduled: 'off',
}

/** The target ring's fill, 0–1: Done days over the target. */
export function ringShare(target: HabitTarget | null): number {
  if (target === null || target.target <= 0) return 0
  return Math.min(1, Math.max(0, target.done / target.target))
}

/** How many pieces the ring is cut into: one per day the target asks for, whole past this many. */
const MAX_RING_PIECES = 12

/** The ring's pieces: one for each day the target asks for ("3 a week" is three), each filled or
 * not, or `null` for a target too large to cut, which fills as one line. */
export function ringPieces(target: HabitTarget | null): boolean[] | null {
  if (target === null || target.target < 1 || target.target > MAX_RING_PIECES) return null
  return Array.from({ length: target.target }, (_, index) => index < target.done)
}

/** The ring's words: "1/3" of the habit's own target, "met" once it is, "—" with nothing due. */
export function ringWords(target: HabitTarget | null): string {
  if (target === null) return '—'
  return ringShare(target) >= 1 ? 'met' : `${target.done}/${target.target}`
}

/** Whether a row's target went from short of it to met: the moment for the milestone burst. */
export function reachedTarget(before: HabitTarget | null, after: HabitTarget | null): boolean {
  return ringShare(before) < 1 && ringShare(after) >= 1
}

/** What a drag does to the days it crosses, decided by the first day pressed: a Done day starts
 * clearing, any other day starts ticking. */
export type PaintMode = 'tick' | 'clear'

export function paintModeFor(result: HabitDayResult): PaintMode {
  return result.status === 'done' ? 'clear' : 'tick'
}

/** Whether `mode` changes this day: ticking skips Done days, clearing skips the rest. */
export function paintChanges(mode: PaintMode, result: HabitDayResult): boolean {
  return mode === 'tick' ? result.status !== 'done' : result.status === 'done'
}

/** The day indexes a drag adds when it moves from `from` to `to`, nearest first, so a fast
 * drag that skips nodes still fills every day between. `from` itself is not included. */
export function stepsBetween(from: number, to: number): number[] {
  if (from === to) return []
  const step = to > from ? 1 : -1
  const out: number[] = []
  for (let index = from + step; index !== to + step; index += step) out.push(index)
  return out
}

/** A day of a habit you tick, as it shows before the server answers: ticked days are Done, cleared
 * days fall back to Open (today), or for an earlier day Not done, or Blank when `frequency` counts
 * by the week or month. */
export function paintedResult(
  result: HabitDayResult,
  mode: PaintMode,
  today: string,
  frequency?: HabitFrequency,
): HabitDayResult {
  if (mode === 'tick') return { ...result, status: 'done', reason: null }
  const byPeriod = frequency === 'times_a_week' || frequency === 'times_a_month'
  const past = byPeriod ? 'blank' : 'not_done'
  return { ...result, status: result.day === today ? 'open' : past, reason: null }
}

/** One cell of the detail heatmap. */
export type HeatCell = {
  day: string
  status: HabitDayStatus | null
  note: string | null
}

/** The detail heatmap: the `recent` days in Monday-first columns, oldest week first. Days
 * before the habit started, or after today, are blank (status null). */
export function heatmapWeeks(recent: HabitDayResult[], notes: HabitNote[]): HeatCell[][] {
  if (recent.length === 0) return []
  const byDay = new Map(recent.map((result) => [result.day, result.status]))
  const noteByDay = new Map(notes.map((note) => [note.day, note.text]))
  const days = [...byDay.keys()].sort()
  const first = parseIsoDate(days[0])
  const last = parseIsoDate(days[days.length - 1])
  const start = new Date(first)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const end = new Date(last)
  end.setDate(end.getDate() + ((7 - end.getDay()) % 7))
  const weeks: HeatCell[][] = []
  for (let at = new Date(start); at <= end; at.setDate(at.getDate() + 7)) {
    const week: HeatCell[] = []
    for (let offset = 0; offset < 7; offset += 1) {
      const date = new Date(at)
      date.setDate(date.getDate() + offset)
      const iso = isoOf(date)
      week.push({ day: iso, status: byDay.get(iso) ?? null, note: noteByDay.get(iso) ?? null })
    }
    weeks.push(week)
  }
  return weeks
}

function isoOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** The sparkline's points: each period's Habits kept share (0–1) in a `width`×`height` box,
 * oldest on the left. A period with nothing judged carries the one before it (0 at the start). */
export function sparkPoints(
  trend: HabitSpanKept[],
  width: number,
  height: number,
): [number, number][] {
  if (trend.length === 0) return []
  let carried = 0
  const step = trend.length === 1 ? 0 : width / (trend.length - 1)
  return trend.map((period, index) => {
    if (period.share !== null) carried = period.share
    return [index * step, height - carried * height]
  })
}

/** A smooth path through `points` (Catmull-Rom as cubic Béziers), and the same path closed to
 * the bottom edge for the area fill. */
export function sparkPaths(
  points: [number, number][],
  height: number,
): { line: string; area: string } {
  if (points.length === 0) return { line: '', area: '' }
  const format = (value: number) => Number(value.toFixed(2))
  let line = `M${format(points[0][0])},${format(points[0][1])}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index]
    const p1 = points[index]
    const p2 = points[index + 1]
    const p3 = points[index + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    line += ` C${format(c1[0])},${format(c1[1])} ${format(c2[0])},${format(c2[1])} ${format(p2[0])},${format(p2[1])}`
  }
  const lastX = format(points[points.length - 1][0])
  const area = `${line} L${lastX},${height} L${format(points[0][0])},${height} Z`
  return { line, area }
}

/** The weekly or monthly count the quick stepper changes: only a "× a week" or "× a month"
 * habit has one. */
export function steppable(rule: Pick<HabitRule, 'frequency' | 'times'>): boolean {
  return rule.frequency === 'times_a_week' || rule.frequency === 'times_a_month'
}

/** The stepper's limits: 1–7 a week, 1–31 a month. */
export function stepTimes(rule: Pick<HabitRule, 'frequency' | 'times'>, by: number): number {
  const most = rule.frequency === 'times_a_month' ? 31 : 7
  return Math.min(most, Math.max(1, (rule.times ?? 1) + by))
}

/** Focus mode's timer, ready for a 25-minute block on this habit. */
export function focusLinkFor(habitName: string): string {
  return timerLinkFor(habitName)
}

/** The note shown for a day, if any. */
export function noteOn(detail: Pick<HabitDetail, 'notes'>, day: string): string {
  return detail.notes.find((note) => note.day === day)?.text ?? ''
}
