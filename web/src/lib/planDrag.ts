// Placing work on the Plan grid: where a drop lands, how long a new session is, and the quick
// "Tomorrow 9:00" slot. Layout only: the API still checks every window it is sent.

import type { QuestTask, RescheduleReason, TimeBlock } from '@/lib/api'
import { addDays, formatBlockDay, formatTime, localToUtc } from '@/lib/timeBlocks'

export const SNAP_MINUTES = 15
export const DEFAULT_SESSION_MINUTES = 60
export const MIN_SESSION_MINUTES = 15
export const MAX_DEFAULT_MINUTES = 4 * 60
const DAY_MINUTES = 24 * 60

/** The drag payload type: a task from the tray, or a session moved on the grid. */
export const DRAG_TYPE = 'application/x-atlas-plan'
export type DragItem = { kind: 'task'; taskId: number } | { kind: 'block'; blockId: number }

export function encodeDrag(item: DragItem): string {
  return item.kind === 'task' ? `task:${item.taskId}` : `block:${item.blockId}`
}

export function decodeDrag(raw: string): DragItem | null {
  const match = /^(task|block):(\d+)$/.exec(raw)
  if (match === null) return null
  const id = Number(match[2])
  return match[1] === 'task' ? { kind: 'task', taskId: id } : { kind: 'block', blockId: id }
}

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
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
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

/** Moving a session keeps its length; it starts where it was dropped. */
export function moveWindow(
  block: Pick<TimeBlock, 'start_at' | 'end_at'>,
  date: string,
  startMinutes: number,
): { start_at: string; end_at: string } {
  const length = Math.round(
    (new Date(block.end_at).getTime() - new Date(block.start_at).getTime()) / 60000,
  )
  const start = new Date(localToUtc(date, timeOf(startMinutes)))
  return {
    start_at: start.toISOString(),
    end_at: new Date(start.getTime() + length * 60000).toISOString(),
  }
}

/** The quick slot for a task that needs a new time: tomorrow at 9:00, local. */
export function tomorrowMorning(today: string): { date: string; minutes: number } {
  return { date: addDays(today, 1), minutes: 9 * 60 }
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
    const label = new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    })
    return `Was due ${label}`
  }
  return 'Needs a new time'
}
