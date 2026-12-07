import { BedDouble, ChevronRight, Smartphone, Target } from 'lucide-react'
import { Link } from 'react-router-dom'

import { LevelIcon, QuestBar } from '@/components/quests/QuestVisuals'
import { Button } from '@/components/ui/button'
import type { MainQuests, QuestGoal, ScreenDashboard, SleepView } from '@/lib/api'
import { weekdayLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { countLabel, progressLabel } from '@/lib/quests'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import { BlockEmpty, HomeBlock } from './HomeBlock'

type BlockProps = { search: string; className?: string }

const MAIN_QUESTS_SHOWN = 4
/** Bars are drawn against at least this many minutes, so a short week doesn't look full. */
const SLEEP_SCALE_MINUTES = 9 * 60
const SCREEN_SCALE_MINUTES = 4 * 60

/** "↑ 32m" / "↓ 42m" / "Same": a change in minutes, written without judging it. */
export function deltaLabel(minutes: number | null): string | null {
  if (minutes === null) return null
  const rounded = Math.round(minutes)
  if (rounded === 0) return 'Same'
  return `${rounded > 0 ? '↑' : '↓'} ${formatMinutes(Math.abs(rounded))}`
}

/** The big figure with a quiet change beside it ("↑ 32m / vs. previous night"). */
function Figure({
  value,
  over = false,
  delta,
  deltaNote,
}: {
  value: string
  over?: boolean
  delta: string | null
  deltaNote: string
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <p
        className={cn(
          'font-display text-[32px] leading-none font-bold tracking-tight tabular-nums md:text-4xl',
          over ? 'text-bad' : 'text-ink',
        )}
      >
        {value}
      </p>
      {delta !== null && (
        <p className="flex flex-col items-end text-xs text-muted">
          <span className="font-mono text-ink tabular-nums">{delta}</span>
          <span>{deltaNote}</span>
        </p>
      )}
    </div>
  )
}

type Bar = {
  day: string
  /** Stacked parts, bottom first; empty for a day with no data or still to come. */
  parts: { minutes: number; className: string }[]
  label: string
}

/** Seven bars, one a day, with the As of day's label in ink. */
function WeekBars({ bars, scale, asOf }: { bars: Bar[]; scale: number; asOf: string }) {
  return (
    <ol className="grid grid-cols-7 items-end gap-2">
      {bars.map((bar) => {
        const total = bar.parts.reduce((sum, part) => sum + part.minutes, 0)
        return (
          <li key={bar.day} className="flex flex-col items-center gap-1.5" title={bar.label}>
            <span className="flex h-16 w-full flex-col justify-end overflow-hidden rounded-md bg-raised">
              {total > 0 && (
                <span
                  className="flex w-full flex-col-reverse overflow-hidden rounded-md"
                  style={{ height: `${Math.max(8, (total / scale) * 100)}%` }}
                >
                  {bar.parts.map((part, index) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: parts have a fixed order
                      key={index}
                      className={part.className}
                      style={{ height: `${(part.minutes / total) * 100}%` }}
                    />
                  ))}
                </span>
              )}
            </span>
            <span className={cn('text-xs', bar.day === asOf ? 'text-ink' : 'text-muted')}>
              {weekdayLabel(bar.day)}
            </span>
            <span className="sr-only">{bar.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** The seven days ending on `asOf`, oldest first: the span of the Sleep and Screen time bars. */
export function lastSevenDays(asOf: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(asOf, index - 6))
}

/** Days the sleep view reads: the seven bars, plus the night before the first one. */
export const SLEEP_DAYS = 8

/** Last night, its change from the night before, and the last seven nights as bars. */
export function SleepCard({
  sleep,
  asOf,
  search,
  className,
}: BlockProps & { sleep: SleepView | null; asOf: string }) {
  const night = sleep?.night ?? null
  const byDay = new Map((sleep?.days ?? []).map((day) => [day.date, day.night]))
  const previous = byDay.get(addDays(asOf, -1)) ?? null
  const bars: Bar[] = lastSevenDays(asOf).map((day) => {
    const value = byDay.get(day) ?? null
    return {
      day,
      parts:
        value === null
          ? []
          : [
              {
                minutes: value.asleep_minutes,
                className: day === asOf ? 'bg-blue' : 'bg-blue-strong/70',
              },
            ],
      label: `${weekdayLabel(day)}: ${value === null ? 'no data' : formatMinutes(value.asleep_minutes)}`,
    }
  })
  const longest = Math.max(
    SLEEP_SCALE_MINUTES,
    ...bars.flatMap((bar) => bar.parts[0]?.minutes ?? 0),
  )
  return (
    <HomeBlock
      id="sleep"
      title="Sleep"
      icon={BedDouble}
      tone="blue"
      to="/stats/sleep"
      aside="Last night"
      search={search}
      unavailable={sleep === null}
      className={className}
    >
      {night === null ? (
        <BlockEmpty>No sleep data for last night.</BlockEmpty>
      ) : (
        <Figure
          value={formatMinutes(night.asleep_minutes)}
          delta={
            previous === null ? null : deltaLabel(night.asleep_minutes - previous.asleep_minutes)
          }
          deltaNote="vs. night before"
        />
      )}
      <WeekBars bars={bars} scale={longest} asOf={asOf} />
    </HomeBlock>
  )
}

/** Minutes of today's daily cap on all screen time, when one is set and active. */
export function dailyTotalCap(screen: ScreenDashboard): number | null {
  const cap = screen.budgets.find(
    (budget) => budget.target_kind === 'total' && budget.period === 'day' && budget.scheduled,
  )
  return cap === undefined ? null : cap.target_value
}

/**
 * Today's screen time, its change from yesterday (or "of 3h cap" while a daily cap on all screen
 * time is active, in red once over it), and the last seven days split into Good, Neutral, and
 * Bad. `days` are daily bars from the screen dashboard covering those seven days.
 */
export function ScreenCard({
  today,
  days,
  asOf,
  search,
  className,
}: BlockProps & {
  today: ScreenDashboard | null
  days: ScreenDashboard['daily'] | null
  asOf: string
}) {
  const cap = today === null ? null : dailyTotalCap(today)
  const total = today?.total ?? null
  const byDay = new Map((days ?? []).map((day) => [day.date, day]))
  const bars: Bar[] = lastSevenDays(asOf).map((day) => {
    const value = byDay.get(day)
    return {
      day,
      parts:
        value === undefined || value.total <= 0
          ? []
          : [
              { minutes: value.useful, className: 'bg-data-good' },
              { minutes: value.neutral, className: 'bg-data-neutral' },
              { minutes: value.waste, className: 'bg-data-bad' },
            ],
      label: `${weekdayLabel(day)}: ${value === undefined ? 'no data' : formatMinutes(value.total)}`,
    }
  })
  const longest = Math.max(
    SCREEN_SCALE_MINUTES,
    ...bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.minutes, 0)),
  )
  return (
    <HomeBlock
      id="screen-time"
      title="Screen time"
      icon={Smartphone}
      tone="cyan"
      to="/stats/screen-time"
      aside="Today"
      search={search}
      unavailable={today === null}
      className={className}
    >
      {total === null ? (
        <BlockEmpty>No screen time data yet today.</BlockEmpty>
      ) : (
        <Figure
          value={formatMinutes(total)}
          over={cap !== null && total > cap}
          delta={
            cap !== null ? `of ${formatMinutes(cap)}` : deltaLabel(today?.delta_minutes ?? null)
          }
          deltaNote={cap !== null ? 'daily cap' : 'vs. yesterday'}
        />
      )}
      {days !== null && (
        <div className="flex flex-col gap-2">
          <WeekBars bars={bars} scale={longest} asOf={asOf} />
          <ul className="flex gap-3 text-xs text-muted" aria-label="Legend">
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-data-good" aria-hidden />
              Good
            </li>
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-data-neutral" aria-hidden />
              Neutral
            </li>
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-data-bad" aria-hidden />
              Bad
            </li>
          </ul>
        </div>
      )}
    </HomeBlock>
  )
}

/** Active goals in the same order as Main quests: each ambition's goals, then independent ones. */
export function activeGoals(quests: MainQuests, limit = MAIN_QUESTS_SHOWN): QuestGoal[] {
  return [...quests.ambitions.flatMap((section) => section.goals), ...quests.independent_goals]
    .filter((goal) => goal.status === 'active' && goal.archived_at === null)
    .slice(0, limit)
}

/** Active goals, each with its progress as a bar and a percentage. */
export function QuestsCard({
  quests,
  search,
  className,
}: BlockProps & { quests: MainQuests | null }) {
  const all = quests === null ? [] : activeGoals(quests, Number.POSITIVE_INFINITY)
  const goals = all.slice(0, MAIN_QUESTS_SHOWN)
  return (
    <HomeBlock
      id="quests"
      title="Quests"
      icon={Target}
      to="/quests"
      aside={all.length > 0 ? `${all.length} active` : undefined}
      search={search}
      unavailable={quests === null}
      className={className}
    >
      {goals.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <BlockEmpty>No goals yet.</BlockEmpty>
          <Button asChild size="sm" variant="outline">
            <Link to={{ pathname: '/quests', search }}>Add a goal</Link>
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {goals.map((goal) => (
            <li key={goal.id}>
              <Link
                to={{ pathname: `/quests/goals/${goal.id}`, search }}
                className="group flex flex-col gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <span className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-accent-strong/40 bg-accent-strong/15">
                    <LevelIcon kind="goal" className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-ink group-hover:underline">
                      {goal.title}
                    </span>
                    <span className="truncate text-xs text-muted">
                      {goal.next_action !== null
                        ? `Next: ${goal.next_action.title}`
                        : countLabel(goal.milestone_count, 'milestone')}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs text-ink tabular-nums">
                    {goal.progress === null ? '—' : progressLabel(goal.progress)}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted group-hover:text-ink"
                    aria-hidden
                  />
                </span>
                <QuestBar value={goal.progress} className="h-1.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </HomeBlock>
  )
}
