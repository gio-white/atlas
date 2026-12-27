import { BedDouble, ChevronRight, type LucideIcon, Smartphone } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'

import '@/components/home/homeCards.css'
import { Glass } from '@/components/glass/Glass'
import type { ScreenDashboard, SleepView } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import {
  type Bar,
  barScale,
  deltaLabel,
  SCREEN_SCALE_MINUTES,
  SLEEP_SCALE_MINUTES,
  screenDayBars,
  sleepByDay,
  sleepDayBars,
} from './StatusCharts'
import { ScreenDetails, SleepDetails } from './StatusDetails'

/** Seven days as small bars, each named by its weekday's first letter. */
function MiniBars({ bars, scale }: { bars: Bar[]; scale: number }) {
  return (
    <ol className="mini-bars">
      {bars.map((bar) => {
        const total = bar.parts.reduce((sum, part) => sum + part.minutes, 0)
        return (
          <li key={bar.key} title={bar.label} data-current={bar.current || undefined}>
            <span className="mini-slot" aria-hidden>
              {total > 0 && (
                <span style={{ height: `${Math.max(8, (total / scale) * 100)}%` }}>
                  {bar.parts.map((part) => (
                    <i
                      key={part.className}
                      className={part.className}
                      style={{ height: `${(part.minutes / total) * 100}%` }}
                    />
                  ))}
                </span>
              )}
            </span>
            <span aria-hidden className="text-2xs leading-none">
              {typeof bar.name === 'string' && bar.name[0]}
            </span>
            <span className="sr-only">{bar.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** One low card: the figure and a note beside a week of bars. The heading leads to its Stats page,
 * a press anywhere else opens its detail window. */
function StatusLine({
  id,
  title,
  icon: Icon,
  tone,
  to,
  search,
  value,
  note,
  over = false,
  bars,
  onOpen,
}: {
  id: string
  title: string
  icon: LucideIcon
  tone: string
  to: string
  search: string
  value: string
  note: string
  over?: boolean
  bars: ReactNode
  onOpen: () => void
}) {
  return (
    <Glass
      as="section"
      variant="panel"
      radius={26}
      aria-labelledby={`home-${id}`}
      className="status-line relative grid min-h-[6.4rem] items-center gap-4 rounded-[26px] px-5 py-3"
    >
      <div className="min-w-0">
        <h2 id={`home-${id}`} className="text-sm font-semibold text-ink">
          <Link
            to={{ pathname: to, search }}
            className="relative z-[2] inline-flex items-center gap-1.5 whitespace-nowrap hover:text-accent focus-visible:text-accent focus-visible:outline-none"
          >
            <Icon className={cn('size-4 shrink-0', tone)} aria-hidden />
            {title}
            <ChevronRight className="-ml-0.5 size-3.5 text-muted" aria-hidden />
          </Link>
        </h2>
        <p
          className={cn(
            'mt-1 font-display text-[1.625rem] leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums',
            over ? 'text-bad' : 'text-ink',
          )}
        >
          {value}
        </p>
        <p className="truncate text-xs text-muted" title={note}>
          {note}
        </p>
      </div>
      {bars}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${title} details`}
        aria-haspopup="dialog"
        className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] hover:bg-ink/[0.03] focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      />
    </Glass>
  )
}

const FAILED = 'Couldn’t load this right now.'

/**
 * Sleep and Screen time as two low cards, one above the other, at the right of Home's first row on
 * a wide screen; narrower ones have the larger `SleepCard` and `ScreenCard`. Each shows the day
 * against your goal or limit with its last seven days, and opens the same detail window.
 */
export function StatusStack({
  loading,
  sleep,
  goal,
  screen,
  days,
  limit,
  asOf,
  search,
}: {
  loading: boolean
  /** Null while it loads or when it could not. */
  sleep: SleepView | null
  /** Minutes (`sleepGoal`). */
  goal: number
  screen: ScreenDashboard | null
  days: ScreenDashboard['daily'] | null
  /** Minutes a day (`screenLimit`), null without one. */
  limit: number | null
  asOf: string
  search: string
}) {
  const [open, setOpen] = useState<'sleep' | 'screen' | null>(null)
  const close = () => setOpen(null)

  const night = sleep?.night ?? null
  const before = sleepByDay(sleep).get(addDays(asOf, -1)) ?? null
  const sleepBars = sleepDayBars(sleep, asOf, goal)
  const sinceNight =
    night === null || before === null
      ? null
      : deltaLabel(night.asleep_minutes - before.asleep_minutes)
  const sleepNote =
    sleep === null
      ? FAILED
      : night === null
        ? 'No data for last night'
        : `${sinceNight === null ? '' : `${sinceNight}, `}goal ${formatMinutes(goal)}`

  const total = screen?.total ?? null
  const screenBars = screenDayBars(days, asOf)
  const sinceDay = deltaLabel(screen?.delta_minutes ?? null)
  const screenNote =
    screen === null
      ? FAILED
      : total === null
        ? 'No data yet today'
        : limit !== null
          ? `of ${formatMinutes(limit)}`
          : sinceDay === null
            ? 'Today'
            : `${sinceDay} vs. yesterday`

  return (
    <div className="grid auto-rows-fr gap-3">
      <StatusLine
        id="sleep"
        title="Sleep"
        icon={BedDouble}
        tone="text-blue"
        to="/stats/sleep"
        search={search}
        value={night === null ? '—' : formatMinutes(night.asleep_minutes)}
        note={loading ? '' : sleepNote}
        bars={<MiniBars bars={sleepBars} scale={barScale(sleepBars, SLEEP_SCALE_MINUTES)} />}
        onOpen={() => setOpen('sleep')}
      />
      <StatusLine
        id="screen-time"
        title="Screen time"
        icon={Smartphone}
        tone="text-cyan"
        to="/stats/screen-time"
        search={search}
        value={total === null ? '—' : formatMinutes(total)}
        over={limit !== null && total !== null && total > limit}
        note={loading ? '' : screenNote}
        bars={<MiniBars bars={screenBars} scale={barScale(screenBars, SCREEN_SCALE_MINUTES)} />}
        onOpen={() => setOpen('screen')}
      />
      {/* Built only while open: they read more of the data than the cards do. */}
      {open === 'sleep' && (
        <SleepDetails
          open
          onOpenChange={close}
          sleep={sleep}
          goal={goal}
          asOf={asOf}
          search={search}
        />
      )}
      {open === 'screen' && (
        <ScreenDetails
          open
          onOpenChange={close}
          today={screen}
          days={days}
          limit={limit}
          asOf={asOf}
          search={search}
        />
      )}
    </div>
  )
}
