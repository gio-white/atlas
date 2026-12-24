import { formatDate } from './dates'
// Placing work on the Plan grid: where a drop lands, how long a new session is, and and
// how moves and resizes stay inside a day. Layout only: the API still checks every window it is sent.

import type { QuestTask, RescheduleReason, TimeBlock } from '@/lib/api'
import { addDays, formatBlockDay, formatTime, localToUtc, utcToLocal } from '@/lib/timeBlocks'

const SNAP_MINUTES = 15
const DEFAULT_SESSION_MINUTES = 60
const MIN_SESSION_MINUTES = 15
const MAX_DEFAULT_MINUTES = 4 * 60
const DAY_MINUTES = 24 * 60

/** What is dragged: a task from the shelf, or a session on the grid. */
export type DragItem = { kind: 'task'; taskId: number } | { kind: 'block'; blockId: number }

/** Minutes from midnight under a pointer `offsetY` pixels into a day column, snapped. */
export function minutesAt(offsetY: number, hourPx: number, snap = SNAP_MINUTES): number {
  const raw = Number.isFinite(offsetY) ? (offsetY / hourPx) * 60 : 0
  const snapped = Math.round(raw / snap) * snap
  return Math.min(DAY_MINUTES - snap, Math.max(0, snapped))
}

/** A new session's length: the task's estimate less what is planned, within 15 min – 4 h. */
export function sessionMinutes(task: Pick<QuestTask, 'estimate_minutes' | 'planned_minutes'>) {
  if (task.estimate_minutes === null) return DEFAULT_SESSION_MINUTES
  const left = task.estimate_minutes - task.planned_minutes
  const wanted = left > 0 ? left : task.estimate_minutes
  const rounded = Math.ceil(wanted / SNAP_MINUTES) * SNAP_MINUTES
  return Math.min(MAX_DEFAULT_MINUTES, Math.max(MIN_SESSION_MINUTES, rounded))
}

/** "HH:mm" for minutes from midnight. */
export function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * The UTC window of a session placed at `startMinutes` on local `date`, `minutes` long. It is
 * clipped to the end of that day, so a drop near midnight never spills into the next one.
 */
export function placeWindow(
  date: string,
  startMinutes: number,
  minutes: number,
): { start_at: string; end_at: string; minutes: number } {
  const end = Math.min(DAY_MINUTES, startMinutes + minutes)
  const length = Math.max(MIN_SESSION_MINUTES, end - startMinutes)
  const start = Math.min(startMinutes, DAY_MINUTES - length)
  const endAt =
    start + length >= DAY_MINUTES
      ? localToUtc(addDays(date, 1), '00:00')
      : localToUtc(date, timeOf(start + length))
  return { start_at: localToUtc(date, timeOf(start)), end_at: endAt, minutes: length }
}

/**
 * Moving a session keeps its length and starts where it was dropped, pulled back when needed so
 * it still ends that day. A session longer than the rest of the day (overnight) keeps its start.
 */
export function moveWindow(
  block: Pick<TimeBlock, 'start_at' | 'end_at'>,
  date: string,
  startMinutes: number,
): { start_at: string; end_at: string } {
  const length = blockMinutes(block)
  const { start: from, end: to } = dayPlaces(block)
  const overnight = from !== to
  const at = overnight ? startMinutes : Math.max(0, Math.min(startMinutes, DAY_MINUTES - length))
  const start = new Date(localToUtc(date, timeOf(at)))
  return {
    start_at: start.toISOString(),
    end_at: new Date(start.getTime() + length * 60000).toISOString(),
  }
}

/** The local day a session starts on, and the one its last minute is in. */
function dayPlaces(block: Pick<TimeBlock, 'start_at' | 'end_at'>) {
  const last = new Date(new Date(block.end_at).getTime() - 60000).toISOString()
  return { start: utcToLocal(block.start_at).date, end: utcToLocal(last).date }
}

export function blockMinutes(block: Pick<TimeBlock, 'start_at' | 'end_at'>): number {
  return Math.round((Date.parse(block.end_at) - Date.parse(block.start_at)) / 60000)
}

/** The window between two points dragged over one day, whichever way it was dragged. */
export function spanOf(from: number, to: number): { start: number; minutes: number } {
  const start = Math.min(from, to)
  return { start, minutes: Math.max(MIN_SESSION_MINUTES, Math.abs(to - from)) }
}

/** A new length for a session starting at `start` whose end is dragged to `end`. */
export function resizedMinutes(start: number, end: number): number {
  return Math.min(DAY_MINUTES - start, Math.max(MIN_SESSION_MINUTES, end - start))
}

/** One line on why a task needs a new time. */
export function rescheduleNote(
  reason: RescheduleReason,
  block: Pick<TimeBlock, 'start_at'> | null,
  dueOn: string | null,
): string {
  if (reason === 'unconfirmed' && block !== null)
    return `Not confirmed · ${formatBlockDay(block.start_at)} ${formatTime(block.start_at)}`
  if (reason === 'missed' && block !== null)
    return `Didn’t happen · ${formatBlockDay(block.start_at)} ${formatTime(block.start_at)}`
  if (reason === 'overdue' && dueOn !== null) {
    const [year, month, day] = dueOn.split('-').map(Number)
    const label = formatDate(new Date(year, month - 1, day), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    })
    return `Was due ${label}`
  }
  return 'Needs a new time'
}
