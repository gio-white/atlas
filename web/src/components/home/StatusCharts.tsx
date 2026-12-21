import type { ScreenDashboard, SleepView } from '@/lib/api'
import { weekdayLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { recentWeeks, weekAverage, weekSpanLabel, weekSpanLines } from '@/lib/homeWeeks'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

/**
 * What Home's Sleep and Screen time cards and their detail windows share: the big figure, the
 * bars, and the bars each view draws. The card and its window build their bars here, so they
 * can't disagree.
 */

/** Bars are drawn against at least this many minutes, so a short week doesn't look full. */
export const SLEEP_SCALE_MINUTES = 9 * 60
export const SCREEN_SCALE_MINUTES = 4 * 60

/** "↑ 32m" / "↓ 42m" / "Same": a change in minutes, written without judging it. */
export function deltaLabel(minutes: number | null): string | null {
  if (minutes === null) return null
  const rounded = Math.round(minutes)
  if (rounded === 0) return 'Same'
  return `${rounded > 0 ? '↑' : '↓'} ${formatMinutes(Math.abs(rounded))}`
}

/** The seven days ending on `asOf`, oldest first: the span of the Day view's bars. */
export function lastSevenDays(asOf: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(asOf, index - 6))
}

/**
 * The big figure, what it is under it ("Last night", "Average of 5 nights this week"), and a
 * quiet change beside it ("↑ 32m / vs. night before"). Beside the bars on a wide card the
 * change goes on one line under the caption instead.
 */
export function Figure({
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
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 @min-[17rem]:flex-col @min-[17rem]:flex-nowrap @min-[17rem]:items-start @min-[17rem]:justify-start @min-[17rem]:gap-1">
      <p className="flex min-w-0 flex-col gap-1.5">
        <span
          className={cn(
            'font-display text-3xl leading-none font-bold tracking-tight tabular-nums',
            over ? 'text-bad' : 'text-ink',
          )}
        >
          {value}
        </span>
        <span className="text-xs text-muted">{caption}</span>
      </p>
      {delta !== null && (
        <p className="flex flex-col items-end text-xs text-muted @min-[17rem]:block @min-[17rem]:[&>span+span]:ml-1">
          <span className="text-ink tabular-nums">{delta}</span>
          <span>{deltaNote}</span>
        </p>
      )}
    </div>
  )
}

export type Bar = {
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
export type BarLine = { minutes: number; label: string }

/**
 * How tall the bars are: `card` is short on a card (a little taller once the card is wide enough
 * to put the bars beside the figure), `detail` is the detail window's.
 */
const BAR_HEIGHT = {
  card: 'h-16 @min-[17rem]:h-[4.5rem]',
  detail: 'h-40',
} as const

/**
 * One bar a day (or a week), with the current one's name in ink. A day with no data shows a
 * dash in its slot. `line` draws your goal or limit across them; `values` writes each bar's
 * total above it (from sm; a phone keeps the space but not the text).
 */
export function Bars({
  bars,
  scale,
  line,
  size = 'card',
  values = false,
}: {
  bars: Bar[]
  scale: number
  line?: BarLine | null
  size?: keyof typeof BAR_HEIGHT
  values?: boolean
}) {
  const linePct = line == null ? null : Math.min(100, (line.minutes / scale) * 100)
  const height = BAR_HEIGHT[size]
  return (
    <div className="relative">
      {line != null && linePct !== null && (
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 z-10',
            values ? 'top-5' : 'top-0',
            height,
          )}
          data-testid="bar-line"
          aria-hidden
        >
          <span
            className="absolute inset-x-0 border-t border-dashed border-ink/45"
            style={{ bottom: `${linePct}%` }}
          />
          <span
            className="absolute right-0 rounded bg-canvas/70 px-1 text-2xs leading-4 text-ink/80 tabular-nums"
            style={{ bottom: `${linePct}%`, transform: 'translateY(calc(100% + 2px))' }}
          >
            {line.label}
          </span>
        </div>
      )}
      <ol
        className="grid items-end gap-1 @min-[22rem]:gap-2"
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map((bar) => {
          const total = bar.parts.reduce((sum, part) => sum + part.minutes, 0)
          return (
            <li key={bar.key} className="flex flex-col items-center gap-1.5" title={bar.label}>
              {values && (
                <span
                  className={cn(
                    // Too tight for seven values on a phone: there the window's figures carry them.
                    'invisible h-3.5 text-2xs leading-none whitespace-nowrap tabular-nums sm:visible',
                    bar.current ? 'text-ink' : 'text-muted',
                  )}
                  aria-hidden
                >
                  {total > 0 ? formatMinutes(Math.round(total)) : ''}
                </span>
              )}
              <span
                className={cn(
                  'flex w-full flex-col justify-end overflow-hidden rounded-md bg-raised',
                  height,
                )}
              >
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
                  'text-center text-2xs leading-tight whitespace-nowrap @min-[22rem]:text-xs',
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
export function barScale(bars: Bar[], floor: number): number {
  return Math.max(
    floor,
    ...bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.minutes, 0)),
  )
}

/** The Good / Neutral / Bad legend under the screen time bars. */
export function ScreenLegend() {
  return (
    <ul
      className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-2xs text-muted @min-[22rem]:gap-x-3 @min-[22rem]:text-xs [&>li]:gap-1 @min-[22rem]:[&>li]:gap-1.5"
      aria-label="Legend"
    >
      <li className="flex items-center">
        <span className="size-2 rounded-full bg-data-good" aria-hidden />
        Good
      </li>
      <li className="flex items-center">
        <span className="size-2 rounded-full bg-data-neutral" aria-hidden />
        Neutral
      </li>
      <li className="flex items-center">
        <span className="size-2 rounded-full bg-data-bad" aria-hidden />
        Bad
      </li>
    </ul>
  )
}

// ---- Sleep ---------------------------------------------------------------------------------

/** Minutes asleep each night of the sleep view, by the date the night ends on. */
export function sleepByDay(sleep: SleepView | null) {
  return new Map((sleep?.days ?? []).map((day) => [day.date, day.night]))
}

/** A night's colour: blue, paler under your goal; the current one stronger. */
function sleepTone(minutes: number, goal: number, current: boolean): string {
  if (minutes < goal) return current ? 'bg-blue/55' : 'bg-blue-strong/35'
  return current ? 'bg-blue' : 'bg-blue-strong/80'
}

/** The last seven nights as bars, ending on `asOf`. */
export function sleepDayBars(sleep: SleepView | null, asOf: string, goal: number): Bar[] {
  const byDay = sleepByDay(sleep)
  return lastSevenDays(asOf).map((day) => {
    const night = byDay.get(day) ?? null
    return {
      key: day,
      name: weekdayLabel(day),
      current: day === asOf,
      parts:
        night === null
          ? []
          : [
              {
                minutes: night.asleep_minutes,
                className: sleepTone(night.asleep_minutes, goal, day === asOf),
              },
            ],
      missing: night === null && day <= asOf,
      label: `${weekdayLabel(day)}: ${night === null ? 'no data' : formatMinutes(night.asleep_minutes)}`,
    }
  })
}

/** Each of the last five weeks' average night (Monday to Sunday, over the nights logged). */
export function sleepWeeks(sleep: SleepView | null, asOf: string) {
  const byDay = sleepByDay(sleep)
  const asleepOn = (day: string) => {
    const night = byDay.get(day) ?? null
    return night === null ? null : { asleep: night.asleep_minutes }
  }
  return recentWeeks(asOf).map((monday) => ({ monday, value: weekAverage(monday, asOf, asleepOn) }))
}

/** The last five weeks' average nights as bars. */
export function sleepWeekBars(weeks: ReturnType<typeof sleepWeeks>, goal: number): Bar[] {
  return weeks.map(({ monday, value }, index) => {
    const current = index === weeks.length - 1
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
                className: sleepTone(value.average.asleep, goal, current),
              },
            ],
      label: `${weekSpanLabel(monday)}: ${value === null ? 'no data' : `${formatMinutes(value.average.asleep)} average`}`,
    }
  })
}

// ---- Screen time ---------------------------------------------------------------------------

function screenParts(value: { useful: number; neutral: number; waste: number }) {
  return [
    { minutes: value.useful, className: 'bg-data-good' },
    { minutes: value.neutral, className: 'bg-data-neutral' },
    { minutes: value.waste, className: 'bg-data-bad' },
  ]
}

/** The last seven days of screen time as bars, ending on `asOf`, split Good / Neutral / Bad. */
export function screenDayBars(days: ScreenDashboard['daily'] | null, asOf: string): Bar[] {
  const byDay = new Map((days ?? []).map((day) => [day.date, day]))
  return lastSevenDays(asOf).map((day) => {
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
}

/** Each of the last five weeks' average day of screen time (over the days with screen time). */
export function screenWeeks(days: ScreenDashboard['daily'] | null, asOf: string) {
  const byDay = new Map((days ?? []).map((day) => [day.date, day]))
  const usedOn = (day: string) => {
    const value = byDay.get(day)
    return value === undefined || value.total <= 0
      ? null
      : { total: value.total, useful: value.useful, neutral: value.neutral, waste: value.waste }
  }
  return recentWeeks(asOf).map((monday) => ({
    monday,
    value: days === null ? null : weekAverage(monday, asOf, usedOn),
  }))
}

/** The last five weeks' average days of screen time as bars. */
export function screenWeekBars(weeks: ReturnType<typeof screenWeeks>): Bar[] {
  return weeks.map(({ monday, value }, index) => ({
    key: monday,
    name: weekSpanLines(monday),
    current: index === weeks.length - 1,
    parts: value === null ? [] : screenParts(value.average),
    label: `${weekSpanLabel(monday)}: ${value === null ? 'no data' : `${formatMinutes(value.average.total)} average`}`,
  }))
}
