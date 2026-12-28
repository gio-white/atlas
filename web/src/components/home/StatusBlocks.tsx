import { BedDouble, Smartphone } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Segmented } from '@/components/glass/Segmented'
import type { HabitsToday } from '@/components/home/HabitsTodayBlock'
import { Leaving } from '@/components/ui/leaving'
import { StableSwap } from '@/components/ui/stable-swap'
import type { ScreenDashboard, SleepView } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { type CardView, daysToLoad, readCardView, saveCardView } from '@/lib/homeWeeks'
import { countLabel } from '@/lib/quests'
import { addDays } from '@/lib/timeBlocks'

import { BlockEmpty, HomeBlock } from './HomeBlock'
import {
  Bars,
  barScale,
  deltaLabel,
  Figure,
  SCREEN_SCALE_MINUTES,
  ScreenLegend,
  SLEEP_SCALE_MINUTES,
  screenDayBars,
  screenWeekBars,
  screenWeeks,
  sleepByDay,
  sleepDayBars,
  sleepWeekBars,
  sleepWeeks,
} from './StatusCharts'
import { ScreenDetails, SleepDetails } from './StatusDetails'

export { deltaLabel } from './StatusCharts'

type BlockProps = { search: string; className?: string }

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
/** Minutes of today's daily cap on all screen time, when one is set and active. */
export function dailyTotalCap(screen: ScreenDashboard): number | null {
  const cap = screen.budgets.find(
    (budget) => budget.target_kind === 'total' && budget.period === 'day' && budget.scheduled,
  )
  return cap === undefined ? null : cap.target_value
}

/**
 * A Sleep or Screen time card's body: the figure (and a legend) beside the bars once the card is
 * wide enough, above them on a phone. Pressing anywhere on it opens the card's detail window,
 * like the expand button in its heading.
 */
function StatusBody({
  figure,
  legend,
  bars,
  onOpen,
  label,
}: {
  figure: ReactNode
  legend?: ReactNode
  bars: ReactNode
  onOpen: () => void
  label: string
}) {
  return (
    <div className="group/body relative @container">
      <div className="flex flex-col gap-4 @min-[17rem]:flex-row @min-[17rem]:items-end @min-[17rem]:gap-3 @min-[22rem]:gap-5">
        <div className="flex shrink-0 flex-col justify-between gap-3 self-stretch @min-[17rem]:w-[8.25rem] @min-[22rem]:w-44">
          {figure}
          {legend}
        </div>
        <div className="min-w-0 flex-1">{bars}</div>
      </div>
      {/* The whole body is a way into the detail window for a pointer; the heading's expand
          button is the one keyboards and screen readers use. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        title={label}
        onClick={onOpen}
        className="absolute -inset-2 z-20 cursor-pointer rounded-xl hover:bg-ink/[0.03]"
      />
    </div>
  )
}

/**
 * Day: last night, its change from the night before, and the last seven nights as bars. Week:
 * this week's average night (Monday to Sunday, over the nights logged), its change from last
 * week's, and the last five weeks' averages as bars. The expand button (or a press on the body)
 * opens `SleepDetails`.
 */
export function SleepCard({
  sleep,
  goal = DEFAULT_SLEEP_GOAL,
  asOf,
  search,
  className,
}: BlockProps & {
  sleep: SleepView | null
  /** Minutes, written in the caption; nights under it are a paler blue (`sleepGoal`). */
  goal?: number
  asOf: string
}) {
  const [view, setView] = useState<CardView>(() => readCardView('sleep'))
  const [open, setOpen] = useState(false)
  const byDay = sleepByDay(sleep)
  const goalText = `goal ${formatMinutes(goal)}`

  const render = (shown: CardView) => {
    let figure: ReactNode
    let bars: ReturnType<typeof sleepDayBars>
    if (shown === 'day') {
      const night = sleep?.night ?? null
      const previous = byDay.get(addDays(asOf, -1)) ?? null
      figure =
        night === null ? (
          <BlockEmpty>No sleep data for last night.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(night.asleep_minutes)}
            caption={`Last night · ${goalText}`}
            delta={
              previous === null ? null : deltaLabel(night.asleep_minutes - previous.asleep_minutes)
            }
            deltaNote="vs. night before"
          />
        )
      bars = sleepDayBars(sleep, asOf, goal)
    } else {
      const weeks = sleepWeeks(sleep, asOf)
      const [previous, current] = weeks.slice(-2).map((week) => week.value)
      figure =
        current === null ? (
          <BlockEmpty>No sleep data this week yet.</BlockEmpty>
        ) : (
          <Figure
            value={formatMinutes(current.average.asleep)}
            caption={`${countLabel(current.days, 'night')} this week · ${goalText}`}
            delta={
              previous === null
                ? null
                : deltaLabel(current.average.asleep - previous.average.asleep)
            }
            deltaNote="vs. last week"
          />
        )
      bars = sleepWeekBars(weeks, goal)
    }
    return (
      <StatusBody
        figure={figure}
        bars={<Bars bars={bars} scale={barScale(bars, SLEEP_SCALE_MINUTES)} />}
        onOpen={() => setOpen(true)}
        label="Sleep details"
      />
    )
  }
  return (
    <>
      <HomeBlock
        id="sleep"
        title="Sleep"
        icon={BedDouble}
        tone="blue"
        to="/prism/sleep"
        control={<ViewToggle card="sleep" label="Sleep view" value={view} onChange={setView} />}
        expand={{ label: 'Sleep details', onOpen: () => setOpen(true) }}
        search={search}
        unavailable={sleep === null}
        className={className}
      >
        <StableSwap active={view} views={{ day: render('day'), week: render('week') }} />
      </HomeBlock>
      {/* Built only while open: it reads more of the data than the card does. */}
      <Leaving>
        {open && (
          <SleepDetails
            open={open}
            onOpenChange={setOpen}
            sleep={sleep}
            goal={goal}
            asOf={asOf}
            search={search}
          />
        )}
      </Leaving>
    </>
  )
}

/**
 * Day: today's screen time, its change from yesterday (or "of 3h cap" while a daily cap on all
 * screen time is active, in red once over it), and the last seven days split into Good, Neutral,
 * and Bad. Week: this week's average day (Monday to Sunday, over the days with screen time), its
 * change from last week's, and the last five weeks' average days, split the same way. `days` are
 * the screen dashboard's daily bars covering those five weeks. The expand button (or a press on
 * the body) opens `ScreenDetails`.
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
  const [open, setOpen] = useState(false)

  const render = (shown: CardView) => {
    let figure: ReactNode
    let bars: ReturnType<typeof screenDayBars>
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
      bars = screenDayBars(days, asOf)
    } else {
      const weeks = screenWeeks(days, asOf)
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
      bars = screenWeekBars(weeks)
    }
    return (
      <StatusBody
        figure={figure}
        legend={days !== null ? <ScreenLegend /> : undefined}
        bars={
          days !== null && (
            <Bars
              bars={bars}
              scale={barScale(bars, SCREEN_SCALE_MINUTES)}
              line={
                shown === 'day' && limit !== null
                  ? { minutes: limit, label: `${formatMinutes(limit)} limit` }
                  : null
              }
            />
          )
        }
        onOpen={() => setOpen(true)}
        label="Screen time details"
      />
    )
  }
  return (
    <>
      <HomeBlock
        id="screen-time"
        title="Screen time"
        icon={Smartphone}
        tone="cyan"
        to="/prism/screen-time"
        control={
          <ViewToggle card="screen" label="Screen time view" value={view} onChange={setView} />
        }
        expand={{ label: 'Screen time details', onOpen: () => setOpen(true) }}
        search={search}
        unavailable={today === null}
        className={className}
      >
        <StableSwap active={view} views={{ day: render('day'), week: render('week') }} />
      </HomeBlock>
      <Leaving>
        {open && (
          <ScreenDetails
            open={open}
            onOpenChange={setOpen}
            today={today}
            days={days}
            limit={limit}
            asOf={asOf}
            search={search}
          />
        )}
      </Leaving>
    </>
  )
}
