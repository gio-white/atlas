/**
 * The day dial on Home (`components/home/DayDial.tsx`): a 24-hour ring, midnight at the top and
 * clockwise, with a tick for each quarter of an hour. The geometry and what each tick stands for;
 * nothing here decides a session's state, which comes from the API.
 */

import type { ScheduledBlock } from '@/lib/api'
import type { Daylight } from '@/lib/daylight'
import { localToUtc } from '@/lib/timeBlocks'

/** The dial is drawn in a square of this size, centred. */
export const DIAL = 300
const CENTRE = DIAL / 2
export const TICKS = 96
const HOUR = 3_600_000

/** A stretch of the day in hours since its midnight; `from` is negative for the evening before. */
export type Span = { from: number; to: number }

/** Hours from the local midnight that opens `day` to an instant (so a 23:30 bedtime is −0.5). */
export function hoursInto(day: string, instant: string | Date): number {
  const at = typeof instant === 'string' ? Date.parse(instant) : instant.getTime()
  return (at - Date.parse(localToUtc(day, '00:00'))) / HOUR
}

/** The point at `hour` on a circle of `radius` round the dial's centre. */
export function dialPoint(radius: number, hour: number): [number, number] {
  const angle = (hour / 24) * 2 * Math.PI - Math.PI / 2
  return [CENTRE + radius * Math.cos(angle), CENTRE + radius * Math.sin(angle)]
}

/** The hour a point on the dial stands for, and how far it is from the centre. */
export function hourAt(x: number, y: number): { hour: number; radius: number } {
  const angle = Math.atan2(y - CENTRE, x - CENTRE) + Math.PI / 2
  const turn = (angle + 2 * Math.PI) % (2 * Math.PI)
  return { hour: (turn / (2 * Math.PI)) * 24, radius: Math.hypot(x - CENTRE, y - CENTRE) }
}

/** The sessions the dial draws, in time order: cancelled ones are left out. */
export function dialSessions(blocks: ScheduledBlock[]): ScheduledBlock[] {
  return blocks
    .filter((item) => item.block.status !== 'cancelled')
    .sort((a, b) => a.block.start_at.localeCompare(b.block.start_at))
}

export function sessionSpan(day: string, { block }: ScheduledBlock): Span {
  return { from: hoursInto(day, block.start_at), to: hoursInto(day, block.end_at) }
}

/** What a tick stands for: a session (by its place in the list), your sleep, or just the light. */
export type Tick =
  | { hour: number; kind: 'session'; index: number }
  | { hour: number; kind: 'sleep' | 'day' | 'night' }

/** Every tick of the ring, midnight first. A session wins over sleep, and sleep over the light. */
export function dialTicks(sessions: Span[], sleep: Span | null, sun: Span | null): Tick[] {
  const inside = (span: Span, hour: number) => hour >= span.from && hour < span.to
  return Array.from({ length: TICKS }, (_, i) => {
    const hour = (i * 24) / TICKS
    // The middle of the quarter, so a session shows for the time it fills.
    const middle = hour + 12 / TICKS
    const index = sessions.findIndex((span) => inside(span, middle))
    if (index >= 0) return { hour, kind: 'session', index }
    if (sleep !== null && (inside(sleep, middle) || inside(sleep, middle - 24)))
      return { hour, kind: 'sleep' }
    return { hour, kind: sun !== null && inside(sun, middle) ? 'day' : 'night' }
  })
}

/** Which session a press at `hour` picks: the one it falls in, or the nearest within 15 minutes. */
export function sessionAt(sessions: Span[], hour: number): number | null {
  let best: number | null = null
  let gap = 0.25
  sessions.forEach((span, index) => {
    const away = Math.max(span.from - hour, hour - span.to, 0)
    if (away < gap) {
      best = index
      gap = away
    }
  })
  return best
}

/** Starts closer than this share one hour label, so labels never touch. */
const LABEL_GAP = 0.9

/** The start hours that get a label round the ring: each one clear of the label before it. */
export function labelledStarts(starts: number[]): number[] {
  const shown: number[] = []
  for (const hour of [...starts].sort((a, b) => a - b)) {
    const last = shown[shown.length - 1]
    if (last !== undefined && hour - last < LABEL_GAP) continue
    if (shown.length > 0 && shown[0] + 24 - hour < LABEL_GAP) continue
    shown.push(hour)
  }
  return shown
}

/** The session that matters now: the one running, else the next to start; null when none is left. */
export function currentSession(
  sessions: ScheduledBlock[],
  now: Date,
): { item: ScheduledBlock; running: boolean } | null {
  const at = now.getTime()
  const item = sessions.find(
    ({ block }) => block.status === 'scheduled' && Date.parse(block.end_at) > at,
  )
  return item === undefined ? null : { item, running: Date.parse(item.block.start_at) <= at }
}

/** Whole minutes from `now` until an instant, at least 1. */
export function minutesUntil(now: Date, instant: string): number {
  return Math.max(1, Math.round((Date.parse(instant) - now.getTime()) / 60_000))
}

/** Daylight as hours of `day`. */
export function sunSpan(day: string, sun: Daylight | null): Span | null {
  if (sun === null) return null
  return { from: hoursInto(day, sun.sunrise), to: hoursInto(day, sun.sunset) }
}
