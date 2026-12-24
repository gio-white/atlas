/** How Home's Quests card draws the goals you pinned. Every figure comes from the API
 * (`/views/pinned-goals`); this only words them and places them. */

import type { PinnedGoal, ScheduledBlock } from '@/lib/api'
import { dayLabel, shortDateLabel } from '@/lib/dates'
import { addDays, utcToLocal } from '@/lib/timeBlocks'

/** How many goals fit on Home (`PINNED_GOALS` in `services/quests.py`). */
export const MAX_PINNED = 3
/** Quiet for longer than this, a goal's stream turns cold (the map's warm week, `WARM_DAYS`). */
const WARM_DAYS = 7

export type DayState = 'ask' | 'planned' | 'done' | 'missed'

const blockState = ({ block }: ScheduledBlock): DayState =>
  block.status === 'completed'
    ? 'done'
    : block.status === 'missed'
      ? 'missed'
      : block.unconfirmed
        ? 'ask'
        : 'planned'

/** What a day with several sessions shows first: what still needs you. */
const DAY_ORDER: DayState[] = ['ask', 'planned', 'done', 'missed']

/** One chip for each day this week that holds a session for the goal. */
export function sessionDays(sessions: ScheduledBlock[]): { day: string; state: DayState }[] {
  const days = new Map<string, DayState>()
  for (const session of sessions) {
    const day = utcToLocal(session.block.start_at).date
    const state = blockState(session)
    const before = days.get(day)
    if (before === undefined || DAY_ORDER.indexOf(state) < DAY_ORDER.indexOf(before))
      days.set(day, state)
  }
  return [...days].map(([day, state]) => ({ day, state })).sort((a, b) => (a.day < b.day ? -1 : 1))
}

/** A stream's thickness in pixels: 3 for none, up to 11, by the hours of the last three weeks. */
export function streamWidth({ weeks }: PinnedGoal): number {
  const minutes = weeks.slice(-3).reduce((sum, week) => sum + week.minutes, 0)
  return Math.round((3 + Math.min(8, minutes / 60)) * 10) / 10
}

export const isCold = ({ activity }: PinnedGoal) => activity.quiet_days > WARM_DAYS

function span(days: number): string {
  if (days < 14) return days === 1 ? '1 day' : `${days} days`
  if (days < 63) return `${Math.round(days / 7)} weeks`
  return `${Math.round(days / 30)} months`
}

export type Outlook = {
  title: string
  /** Both in one line, for a goal's card. */
  brief: string
  /** What stands under it: against the goal's own date, or why there is no forecast. */
  detail: string
  tone: 'good' | 'warn' | 'muted'
}

const none = (why: string, tone: Outlook['tone'] = 'muted'): Outlook => ({
  title: 'No forecast',
  detail: why,
  brief: why,
  tone,
})

/** When the goal is done at this pace, in words. */
export function outlook(pinned: PinnedGoal, today: string): Outlook {
  const { forecast, activity, goal } = pinned
  if (goal.progress === null) return none('Not broken down yet')
  if (goal.progress >= 1)
    return {
      title: 'All done',
      detail: 'Ready to complete',
      brief: 'All done, ready to complete',
      tone: 'good',
    }
  if (forecast === null) {
    if (activity.last_worked_on === null) return none('Not started yet')
    return isCold(pinned)
      ? none(`Going cold, ${span(activity.quiet_days)}`, 'warn')
      : none('No progress to go by yet')
  }
  const { on, days_late: late } = forecast
  // The year only where it could be mistaken for the coming one.
  const title = `Done by ${dayNumber(on) - dayNumber(today) > 330 ? dayLabel(on) : shortDateLabel(on)}`
  if (late === null) return { title, detail: 'At this pace', brief: title, tone: 'good' }
  const against =
    late === 0 ? 'on its date' : `${span(Math.abs(late))} ${late < 0 ? 'early' : 'late'}`
  return {
    title,
    detail: `${against[0].toUpperCase()}${against.slice(1)}, at this pace`,
    brief: `${title}, ${against}`,
    tone: late > 0 ? 'warn' : 'good',
  }
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

export type RoadStop = {
  key: string
  kind: 'milestone' | 'today' | 'pace' | 'target'
  /** 0 … 1 along the road. */
  at: number
  label: string
  detail?: string
  done?: boolean
}

/**
 * The goal's road, from the day it began to its date (or, without one or when it runs late, to the
 * forecast). Today and the two dates sit in time, except that Today leaves room for the milestones
 * on both sides of it: those have no date of their own, so they are spread in order, the finished
 * ones before today.
 */
export function roadStops(pinned: PinnedGoal, today: string): RoadStop[] {
  const { goal, milestones, forecast, started_on } = pinned
  const start = dayNumber(started_on)
  const now = dayNumber(today)
  const dates = [goal.due_on, forecast?.on ?? null].filter((day) => day !== null)
  const end = Math.max(now + 1, ...dates.map(dayNumber))
  const share = (day: number) => (day - start) / Math.max(1, end - start)
  const done = milestones.filter((milestone) => milestone.status === 'completed')
  const ahead = milestones.filter((milestone) => milestone.status !== 'completed')
  const room = Math.min(0.13, 0.8 / (milestones.length + 2))
  const earliest = room * (done.length + 1)
  const latest = 1 - room * (ahead.length + 1)
  const here =
    dates.length === 0
      ? Math.max(earliest, Math.min(latest, 0.3))
      : Math.max(earliest, Math.min(latest, share(now)))
  const inTime = (day: string) =>
    here + ((1 - here) * (dayNumber(day) - now)) / Math.max(1, end - now)
  const stops: RoadStop[] = [
    ...done.map((milestone, index) => ({
      key: `milestone-${milestone.id}`,
      kind: 'milestone' as const,
      at: (here * (index + 1)) / (done.length + 1),
      label: milestone.title,
      done: true,
    })),
    { key: 'today', kind: 'today', at: here, label: 'Today' },
    ...ahead.map((milestone, index) => ({
      key: `milestone-${milestone.id}`,
      kind: 'milestone' as const,
      at: here + ((1 - here) * (index + 1)) / (ahead.length + 1),
      label: milestone.title,
      detail: milestone.progress ? `${Math.round(milestone.progress * 100)}%` : undefined,
    })),
  ]
  if (forecast !== null)
    stops.push({ key: 'pace', kind: 'pace', at: inTime(forecast.on), label: 'Your pace' })
  if (goal.due_on !== null)
    stops.push({
      key: 'target',
      kind: 'target',
      at: goal.due_on < today ? here : inTime(goal.due_on),
      label: shortDateLabel(goal.due_on),
      detail: 'Target',
    })
  return stops
}

/** Names of the six weeks a goal's bars stand for: "9 Nov to 15 Nov". */
export const weekName = (start: string) =>
  `${shortDateLabel(start)} to ${shortDateLabel(addDays(start, 6))}`
