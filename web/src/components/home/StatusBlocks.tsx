import { BedDouble, Check, ChevronRight, Smartphone, Target } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import type { HabitsToday } from '@/components/home/HabitsTodayBlock'
import { LEVEL_TONES, LevelIcon, QuestBar } from '@/components/quests/QuestVisuals'
import { Button } from '@/components/ui/button'
import { StableSwap } from '@/components/ui/stable-swap'
import {
  type MainQuests,
  type QuestGoal,
  type ScreenDashboard,
  type SleepView,
  updateQuestTask,
} from '@/lib/api'
import { weekdayLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import {
  type CardView,
  daysToLoad,
  readCardView,
  recentWeeks,
  saveCardView,
  weekAverage,
  weekSpanLabel,
  weekSpanLines,
} from '@/lib/homeWeeks'
import { countLabel, progressLabel } from '@/lib/quests'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import { BlockEmpty, HomeBlock } from './HomeBlock'
import { Segmented } from './Segmented'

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

/**
 * The big figure, what it is under it ("Last night", "Average of 5 nights this week"), and a
 * quiet change beside it ("↑ 32m / vs. night before").
 */
function Figure({
  value,
  caption,
  over = false,
  delta,
  deltaNote,
}: {
  value: string
  caption: string
  over?: boolean
  delta: string | null
  deltaNote: string
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
      <p className="flex min-w-0 flex-col gap-1.5">
        <span
          className={cn(
            'font-display text-[32px] leading-none font-bold tracking-tight tabular-nums md:text-4xl',
            over ? 'text-bad' : 'text-ink',
          )}
        >
          {value}
        </span>
        <span className="text-xs text-muted">{caption}</span>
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
  key: string
  /** What the bar is under it: a weekday ("Thu"), or a week's span on two lines ("9–15", "Nov"). */
  name: string | { days: string; months: string }
  /** The As of day, or the As of day's week: its name is in ink. */
  current: boolean
  /** Stacked parts, bottom first; empty for a day or week with no data or still to come. */
  parts: { minutes: number; className: string }[]
  label: string
  /** A past day with nothing recorded: its slot shows a dash. */
  missing?: boolean
}

/** A dashed line across the bars at a goal or a limit, with its value at the right end. */
type BarLine = { minutes: number; label: string }

/**
 * One bar a day (or a week), with the current one's name in ink. A day with no data shows a
 * dash in its slot. `line` draws your goal or limit across them.
 */
function Bars({ bars, scale, line }: { bars: Bar[]; scale: number; line?: BarLine | null }) {
  const linePct = line == null ? null : Math.min(100, (line.minutes / scale) * 100)
  return (
    <div className="relative">
      {line != null && linePct !== null && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 xl:h-36"
          data-testid="bar-line"
          aria-hidden
        >
          <span
            className="absolute inset-x-0 border-t border-dashed border-ink/45"
            style={{ bottom: `${linePct}%` }}
          />
          <span
            className="absolute right-0 rounded bg-canvas/70 px-1 font-mono text-[10px] leading-4 text-ink/80 tabular-nums"
            style={{ bottom: `${linePct}%`, transform: 'translateY(calc(100% + 2px))' }}
          >
            {line.label}
          </span>
        </div>
      )}
      <ol
        className="grid items-end gap-2"
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map((bar) => {
          const total = bar.parts.reduce((sum, part) => sum + part.minutes, 0)
          return (
            <li key={bar.key} className="flex flex-col items-center gap-1.5" title={bar.label}>
              <span className="flex h-16 w-full flex-col justify-end overflow-hidden rounded-md bg-raised xl:h-36">
                {total === 0 && bar.missing && (
                  <span className="mb-auto pt-6 text-center text-xs text-muted/70" aria-hidden>
                    –
                  </span>
                )}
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
              <span
                className={cn(
                  'text-center text-xs leading-tight whitespace-nowrap',
                  bar.current ? 'text-ink' : 'text-muted',
                )}
                aria-hidden
              >
                {typeof bar.name === 'string' ? (
                  bar.name
                ) : (
                  <>
                    <span className="block tabular-nums">{bar.name.days}</span>
                    <span className="block">{bar.name.months}</span>
                  </>
                )}
              </span>
              <span className="sr-only">{bar.label}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** The bars' scale: at least `floor` minutes, so a short week doesn't look full. */
function barScale(bars: Bar[], floor: number): number {
  return Math.max(
    floor,
    ...bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.minutes, 0)),
  )
}

/** The small Day / Week switch in a card's heading; the choice is kept on this device. */
function ViewToggle({
  card,
  label,
  value,
  onChange,
}: {
  card: string
  label: string
  value: CardView
  onChange: (next: CardView) => void
}) {
  return (
    <Segmented
      label={label}
      options={[
        { id: 'day', label: 'Day' },
        { id: 'week', label: 'Week' },
      ]}
      value={value}
      onChange={(next) => {
        saveCardView(card, next)
        onChange(next)
      }}
    />
  )
}

/** The seven days ending on `asOf`, oldest first: the span of the Day view's bars. */
export function lastSevenDays(asOf: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(asOf, index - 6))
}

/** The sleep goal when you have no "time asleep, at least" habit: 7 hours. */
export const DEFAULT_SLEEP_GOAL = 7 * 60

/** Your sleep goal in minutes: the value of an active "time asleep, at least" habit, or 7h. */
export function sleepGoal(habits: HabitsToday | null): number {
  const rule = habits?.view.rows
    .map((row) => row.habit.rule)
    .find((r) => r.source === 'time_asleep' && r.threshold === 'at_least' && r.value !== null)
  return rule?.value ?? DEFAULT_SLEEP_GOAL
}

/**
 * Your daily screen time limit in minutes: an active daily cap on all screen time, else an
 * active "screen time, at most" habit; null when you have neither.
 */
export function screenLimit(
  screen: ScreenDashboard | null,
  habits: HabitsToday | null,
): number | null {
  const cap = screen === null ? null : dailyTotalCap(screen)
  if (cap !== null) return cap
  const rule = habits?.view.rows
    .map((row) => row.habit.rule)
    .find((r) => r.source === 'screen_total' && r.threshold === 'at_most' && r.value !== null)
  return rule?.value ?? null
}

/** The app you used most today, as "Instagram 48m"; null when there is none. */
export function topAppLabel(screen: ScreenDashboard | null): string | null {
  const top = [...(screen?.apps ?? [])].sort((a, b) => b.minutes - a.minutes)[0]
  return top === undefined || top.minutes <= 0 ? null : `${top.name} ${formatMinutes(top.minutes)}`
}

/** Days the sleep view reads: every day of the Week view's bars (the Day view needs fewer). */
export function sleepDaysToLoad(asOf: string): number {
  return daysToLoad(asOf)
}

/**
 * Day: last night, its change from the night before, and the last seven nights as bars. Week:
 * this week's average night (Monday to Sunday, over the nights logged), its change from last
 * week's, and the last five weeks' averages as bars.
 */
export function SleepCard({
  sleep,
  goal = DEFAULT_SLEEP_GOAL,
  asOf,
  search,
  className,
}: BlockProps & {
  sleep: SleepView | null
  /** Minutes: drawn as a line; nights under it are orange (`sleepGoal`). */
  goal?: number
  asOf: string
}) {
  const tone = (minutes: number, current: boolean) =>
    minutes < goal
      ? current
        ? 'bg-accent-strong'
        : 'bg-accent-strong/60'
      : current
        ? 'bg-blue'
        : 'bg-blue-strong/70'
  const [view, setView] = useState<CardView>(() => readCardView('sleep'))
  const byDay = new Map((sleep?.days ?? []).map((day) => [day.date, day.night]))
  const asleepOn = (day: string) => {
    const night = byDay.get(day) ?? null
    return night === null ? null : { asleep: night.asleep_minutes }
  }

  const render = (shown: CardView) => {
    let figure: ReactNode
    let bars: Bar[]
    if (shown === 'day') {
      const night = sleep?.night ?? null
      const previous = byDay.get(addDays(asOf, -1)) ?? null
      figure =
        night === null ? (
          <BlockEmpty>No sleep data for last night.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(night.asleep_minutes)}
            caption="Last night"
            delta={
              previous === null ? null : deltaLabel(night.asleep_minutes - previous.asleep_minutes)
            }
            deltaNote="vs. night before"
          />
        )
      bars = lastSevenDays(asOf).map((day) => {
        const value = asleepOn(day)
        return {
          key: day,
          name: weekdayLabel(day),
          current: day === asOf,
          parts:
            value === null
              ? []
              : [
                  {
                    minutes: value.asleep,
                    className: tone(value.asleep, day === asOf),
                  },
                ],
          missing: value === null && day <= asOf,
          label: `${weekdayLabel(day)}: ${value === null ? 'no data' : formatMinutes(value.asleep)}`,
        }
      })
    } else {
      const weeks = recentWeeks(asOf).map((monday) => ({
        monday,
        value: weekAverage(monday, asOf, asleepOn),
      }))
      const [previous, current] = weeks.slice(-2).map((week) => week.value)
      figure =
        current === null ? (
          <BlockEmpty>No sleep data this week yet.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(current.average.asleep)}
            caption={`Average of ${countLabel(current.days, 'night')} this week`}
            delta={
              previous === null
                ? null
                : deltaLabel(current.average.asleep - previous.average.asleep)
            }
            deltaNote="vs. last week"
          />
        )
      bars = weeks.map(({ monday, value }, index) => {
        const current = index === weeks.length - 1
        const span = weekSpanLabel(monday)
        return {
          key: monday,
          name: weekSpanLines(monday),
          current,
          parts:
            value === null
              ? []
              : [
                  {
                    minutes: value.average.asleep,
                    className: tone(value.average.asleep, current),
                  },
                ],
          label: `${span}: ${value === null ? 'no data' : `${formatMinutes(value.average.asleep)} average`}`,
        }
      })
    }
    return (
      <>
        {figure}
        <Bars
          bars={bars}
          scale={barScale(bars, SLEEP_SCALE_MINUTES)}
          line={{ minutes: goal, label: `${formatMinutes(goal)} goal` }}
        />
      </>
    )
  }
  return (
    <HomeBlock
      id="sleep"
      title="Sleep"
      icon={BedDouble}
      tone="blue"
      to="/stats/sleep"
      control={<ViewToggle card="sleep" label="Sleep view" value={view} onChange={setView} />}
      search={search}
      unavailable={sleep === null}
      className={className}
    >
      <StableSwap active={view} views={{ day: render('day'), week: render('week') }} />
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

function screenParts(value: { useful: number; neutral: number; waste: number }) {
  return [
    { minutes: value.useful, className: 'bg-data-good' },
    { minutes: value.neutral, className: 'bg-data-neutral' },
    { minutes: value.waste, className: 'bg-data-bad' },
  ]
}

/**
 * Day: today's screen time, its change from yesterday (or "of 3h cap" while a daily cap on all
 * screen time is active, in red once over it), and the last seven days split into Good, Neutral,
 * and Bad. Week: this week's average day (Monday to Sunday, over the days with screen time), its
 * change from last week's, and the last five weeks' average days, split the same way. `days` are
 * the screen dashboard's daily bars covering those five weeks.
 */
export function ScreenCard({
  today,
  days,
  limit = null,
  asOf,
  search,
  className,
}: BlockProps & {
  today: ScreenDashboard | null
  days: ScreenDashboard['daily'] | null
  /** Minutes a day: drawn as a line across the Day view's bars (`screenLimit`). */
  limit?: number | null
  asOf: string
}) {
  const [view, setView] = useState<CardView>(() => readCardView('screen'))
  const byDay = new Map((days ?? []).map((day) => [day.date, day]))
  const usedOn = (day: string) => {
    const value = byDay.get(day)
    return value === undefined || value.total <= 0
      ? null
      : { total: value.total, useful: value.useful, neutral: value.neutral, waste: value.waste }
  }

  const render = (shown: CardView) => {
    let figure: ReactNode
    let bars: Bar[]
    if (shown === 'day') {
      const cap = today === null ? null : dailyTotalCap(today)
      const total = today?.total ?? null
      const top = topAppLabel(today)
      figure =
        total === null ? (
          <BlockEmpty>No screen time data yet today.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(total)}
            caption={top === null ? 'Today' : `Today · most: ${top}`}
            over={(cap ?? limit) !== null && total > (cap ?? limit ?? 0)}
            delta={
              cap !== null ? `of ${formatMinutes(cap)}` : deltaLabel(today?.delta_minutes ?? null)
            }
            deltaNote={cap !== null ? 'daily cap' : 'vs. yesterday'}
          />
        )
      bars = lastSevenDays(asOf).map((day) => {
        const value = byDay.get(day)
        return {
          key: day,
          name: weekdayLabel(day),
          current: day === asOf,
          parts: value === undefined || value.total <= 0 ? [] : screenParts(value),
          missing: (value === undefined || value.total <= 0) && day <= asOf,
          label: `${weekdayLabel(day)}: ${value === undefined ? 'no data' : formatMinutes(value.total)}`,
        }
      })
    } else {
      const weeks = recentWeeks(asOf).map((monday) => ({
        monday,
        value: days === null ? null : weekAverage(monday, asOf, usedOn),
      }))
      const [previous, current] = weeks.slice(-2).map((week) => week.value)
      figure =
        current === null ? (
          <BlockEmpty>No screen time data this week yet.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(current.average.total)}
            caption={`Average of ${countLabel(current.days, 'day')} this week`}
            delta={
              previous === null ? null : deltaLabel(current.average.total - previous.average.total)
            }
            deltaNote="vs. last week"
          />
        )
      bars = weeks.map(({ monday, value }, index) => {
        const span = weekSpanLabel(monday)
        return {
          key: monday,
          name: weekSpanLines(monday),
          current: index === weeks.length - 1,
          parts: value === null ? [] : screenParts(value.average),
          label: `${span}: ${value === null ? 'no data' : `${formatMinutes(value.average.total)} average`}`,
        }
      })
    }
    return (
      <>
        {figure}
        {days !== null && (
          <div className="flex flex-col gap-2">
            <Bars
              bars={bars}
              scale={barScale(bars, SCREEN_SCALE_MINUTES)}
              line={
                shown === 'day' && limit !== null
                  ? { minutes: limit, label: `${formatMinutes(limit)} limit` }
                  : null
              }
            />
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
      </>
    )
  }
  return (
    <HomeBlock
      id="screen-time"
      title="Screen time"
      icon={Smartphone}
      tone="cyan"
      to="/stats/screen-time"
      control={
        <ViewToggle card="screen" label="Screen time view" value={view} onChange={setView} />
      }
      search={search}
      unavailable={today === null}
      className={className}
    >
      <StableSwap active={view} views={{ day: render('day'), week: render('week') }} />
    </HomeBlock>
  )
}

/** Active goals in the same order as Main quests: each ambition's goals, then independent ones. */
export function activeGoals(quests: MainQuests, limit = MAIN_QUESTS_SHOWN): QuestGoal[] {
  return [...quests.ambitions.flatMap((section) => section.goals), ...quests.independent_goals]
    .filter((goal) => goal.status === 'active' && goal.archived_at === null)
    .slice(0, limit)
}

/** Each active goal's ambition title, by goal id (independent goals have none). */
function ambitionOf(quests: MainQuests): Map<number, string> {
  return new Map(
    quests.ambitions.flatMap((section) =>
      section.goals.map((goal) => [goal.id, section.ambition.title] as const),
    ),
  )
}

/**
 * Active goals in the goal tone: each with its ambition, its progress as a bar and a
 * percentage, and its next step, which you can tick off right here.
 */
export function QuestsCard({
  quests,
  search,
  onChanged,
  className,
}: BlockProps & { quests: MainQuests | null; onChanged?: () => Promise<void> | void }) {
  const all = quests === null ? [] : activeGoals(quests, Number.POSITIVE_INFINITY)
  const goals = all.slice(0, MAIN_QUESTS_SHOWN)
  const ambitions = quests === null ? new Map<number, string>() : ambitionOf(quests)
  const [busy, setBusy] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  async function tick(taskId: number) {
    setBusy(taskId)
    setFailed(false)
    try {
      await updateQuestTask(taskId, { status: 'completed' })
      await onChanged?.()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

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
        <ul className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
          {goals.map((goal) => {
            const ambition = ambitions.get(goal.id)
            const next = goal.next_action
            return (
              <li key={goal.id} className="flex flex-col gap-2">
                <Link
                  to={{ pathname: `/quests/goals/${goal.id}`, search }}
                  className="group flex items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <span
                    className={cn(
                      'squircle flex size-10 shrink-0 items-center justify-center',
                      LEVEL_TONES.goal.soft,
                    )}
                  >
                    <LevelIcon kind="goal" className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    {ambition !== undefined && (
                      <span
                        className={cn(
                          'truncate text-[11px] font-medium',
                          LEVEL_TONES.ambition.text,
                        )}
                      >
                        {ambition}
                      </span>
                    )}
                    <span className="truncate font-medium text-ink group-hover:underline">
                      {goal.title}
                    </span>
                  </span>
                  <span
                    className={cn('shrink-0 font-mono text-xs tabular-nums', LEVEL_TONES.goal.text)}
                  >
                    {goal.progress === null ? '—' : progressLabel(goal.progress)}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted group-hover:text-ink"
                    aria-hidden
                  />
                </Link>
                <QuestBar value={goal.progress} kind="goal" className="h-1.5" />
                {next !== null ? (
                  <div className="flex min-w-0 items-center gap-2 text-sm">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void tick(next.id)}
                      aria-label={`Done: ${next.title}`}
                      title="Mark done"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted ring-1 ring-line ring-inset hover:text-good hover:ring-good focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
                    >
                      <Check className="size-3.5" aria-hidden />
                    </button>
                    <span className="truncate text-muted">
                      Next: <span className="text-ink">{next.title}</span>
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    {countLabel(goal.milestone_count, 'milestone')}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {failed && (
        <p role="alert" className="text-sm text-bad">
          Couldn’t mark that done. Try again.
        </p>
      )}
    </HomeBlock>
  )
}
