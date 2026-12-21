import { ArrowUpRight, BedDouble, type LucideIcon, Smartphone } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { ScreenDashboard, ScreenJudgment, SleepView } from '@/lib/api'
import { longDateLabel, shortDateLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { countLabel } from '@/lib/quests'
import {
  consistencyLabel,
  formatClock,
  formatSpread,
  SLEEP_STAGE_META,
  stageShares,
} from '@/lib/sleep'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import {
  Bars,
  barScale,
  deltaLabel,
  lastSevenDays,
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

/** How many of today's apps the Screen time window lists. */
const TOP_APPS_SHOWN = 5

const JUDGMENT_BG: Record<ScreenJudgment, string> = {
  useful: 'bg-data-good',
  neutral: 'bg-data-neutral',
  waste: 'bg-data-bad',
}

type DetailsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  asOf: string
  search: string
}

/**
 * The detail window behind a Home card: a wider, fuller version of the card, with a link to
 * the card's own page at the bottom.
 */
function DetailsWindow({
  open,
  onOpenChange,
  title,
  icon: Icon,
  iconClass,
  asOf,
  to,
  search,
  linkLabel,
  children,
}: Omit<DetailsProps, 'asOf'> & {
  title: string
  icon: LucideIcon
  iconClass: string
  asOf: string
  to: string
  linkLabel: string
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-3xl gap-6 overflow-y-auto rounded-[20px] p-5 md:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className={cn('size-5 shrink-0', iconClass)} aria-hidden />
            {title}
          </DialogTitle>
          <DialogDescription>As of {longDateLabel(asOf)}</DialogDescription>
        </DialogHeader>
        {children}
        <div className="flex justify-end border-t border-line pt-4">
          <Button asChild variant="secondary">
            <Link to={{ pathname: to, search }}>
              {linkLabel}
              <ArrowUpRight className="size-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A figure with its name above it and a quiet note below. */
function Stat({
  label,
  value,
  note,
  over = false,
}: {
  label: string
  value: string
  note?: string | null
  over?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-raised p-3">
      <span className="text-xs text-muted">{label}</span>
      <span
        className={cn(
          'font-display text-2xl leading-none font-bold tracking-tight tabular-nums',
          over ? 'text-bad' : 'text-ink',
        )}
      >
        {value}
      </span>
      <span className="text-xs text-muted">{note ?? '\u00a0'}</span>
    </div>
  )
}

/** A titled part of a detail window. */
function Section({
  title,
  aside,
  children,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {aside !== undefined && <span className="text-xs text-muted">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** One bar split into shares, with each share's name and minutes under it. */
function ShareBar({
  parts,
  label,
}: {
  parts: { key: string; name: string; minutes: number; className: string }[]
  label: string
}) {
  const total = parts.reduce((sum, part) => sum + part.minutes, 0)
  return (
    <div className="flex flex-col gap-2">
      <span
        className="flex h-3 overflow-hidden rounded-full bg-raised"
        role="img"
        aria-label={label}
      >
        {total > 0 &&
          parts.map((part) => (
            <span
              key={part.key}
              className={cn('h-full', part.className)}
              style={{ width: `${(part.minutes / total) * 100}%` }}
            />
          ))}
      </span>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map((part) => (
          <li key={part.key} className="flex items-center gap-1.5">
            <span className={cn('size-2 rounded-full', part.className)} aria-hidden />
            {part.name}
            <span className="font-mono text-ink tabular-nums">{formatMinutes(part.minutes)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Sleep in full: last night (asleep, in bed, bedtime, wake time, and its stages), the last
 * seven nights and the last five weeks' averages with each bar's value, how often you met your
 * goal, and how steady your bedtime and wake time are. Links to the Sleep page.
 */
export function SleepDetails({
  open,
  onOpenChange,
  sleep,
  goal,
  asOf,
  search,
}: DetailsProps & { sleep: SleepView | null; goal: number }) {
  const night = sleep?.night ?? null
  const byDay = sleepByDay(sleep)
  const previous = byDay.get(addDays(asOf, -1)) ?? null
  const dayBars = sleepDayBars(sleep, asOf, goal)
  const weekBars = sleepWeekBars(sleepWeeks(sleep, asOf), goal)
  const line = { minutes: goal, label: `${formatMinutes(goal)} goal` }
  const nights = lastSevenDays(asOf).flatMap((day) => {
    const value = byDay.get(day) ?? null
    return value === null ? [] : [value.asleep_minutes]
  })
  const met = nights.filter((minutes) => minutes >= goal).length
  const average =
    nights.length === 0 ? null : nights.reduce((sum, minutes) => sum + minutes, 0) / nights.length

  return (
    <DetailsWindow
      open={open}
      onOpenChange={onOpenChange}
      title="Sleep"
      icon={BedDouble}
      iconClass="text-blue"
      asOf={asOf}
      to="/stats/sleep"
      search={search}
      linkLabel="Open Sleep"
    >
      <Section title="Last night">
        {night === null ? (
          <p className="text-sm text-muted">No sleep data for last night.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat
                label="Asleep"
                value={formatMinutes(night.asleep_minutes)}
                over={night.asleep_minutes < goal}
                note={
                  previous === null
                    ? null
                    : `${deltaLabel(night.asleep_minutes - previous.asleep_minutes)} vs. night before`
                }
              />
              <Stat label="In bed" value={formatMinutes(night.in_bed_minutes)} />
              <Stat label="Went to bed" value={formatClock(night.bed_offset)} />
              <Stat label="Woke up" value={formatClock(night.wake_offset)} />
            </div>
            {night.segments.length > 0 && (
              <ShareBar
                label="Sleep stages"
                parts={stageShares(night.stages).map((item) => ({
                  key: item.stage,
                  name: SLEEP_STAGE_META[item.stage].label,
                  minutes: item.minutes,
                  className: SLEEP_STAGE_META[item.stage].bg,
                }))}
              />
            )}
          </>
        )}
      </Section>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Section
          title="Last 7 nights"
          aside={
            nights.length === 0
              ? undefined
              : `Goal met ${met} of ${countLabel(nights.length, 'night')}`
          }
        >
          <Bars
            bars={dayBars}
            scale={barScale(dayBars, SLEEP_SCALE_MINUTES)}
            line={line}
            size="detail"
            values
          />
          <p className="text-xs text-muted">
            {average === null
              ? 'No nights logged.'
              : `Average ${formatMinutes(Math.round(average))}`}
          </p>
        </Section>
        <Section title="Weekly average">
          <Bars
            bars={weekBars}
            scale={barScale(weekBars, SLEEP_SCALE_MINUTES)}
            line={line}
            size="detail"
            values
          />
          <p className="text-xs text-muted">Monday to Sunday, over the nights logged.</p>
        </Section>
      </div>

      {sleep !== null && (
        <Section title="Rhythm" aside={`Since ${shortDateLabel(sleep.range_start)}`}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat
              label="Usual bedtime"
              value={formatClock(sleep.average_bed_offset)}
              note={`${formatSpread(sleep.bed_spread)} · ${consistencyLabel(sleep.bed_spread)}`}
            />
            <Stat
              label="Usual wake time"
              value={formatClock(sleep.average_wake_offset)}
              note={`${formatSpread(sleep.wake_spread)} · ${consistencyLabel(sleep.wake_spread)}`}
            />
            <Stat
              label="Average night"
              value={formatMinutes(sleep.average_asleep)}
              note={countLabel(sleep.nights_logged, 'night')}
            />
            <Stat label="Goal" value={formatMinutes(goal)} note="asleep a night" />
          </div>
        </Section>
      )}
    </DetailsWindow>
  )
}

/**
 * Screen time in full: today's total against yesterday and your limit, today's Good / Neutral /
 * Bad split, the apps you used most, the last seven days and the last five weeks' averages with
 * each bar's value, and the dashboard's first tip. Links to the Screen time page.
 */
export function ScreenDetails({
  open,
  onOpenChange,
  today,
  days,
  limit,
  asOf,
  search,
}: DetailsProps & {
  today: ScreenDashboard | null
  days: ScreenDashboard['daily'] | null
  limit: number | null
}) {
  const total = today?.total ?? null
  const dayBars = screenDayBars(days, asOf)
  const weeks = screenWeeks(days, asOf)
  const weekBars = screenWeekBars(weeks)
  const thisWeek = weeks[weeks.length - 1]?.value ?? null
  const lastWeek = weeks[weeks.length - 2]?.value ?? null
  const apps = [...(today?.apps ?? [])]
    .filter((app) => app.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, TOP_APPS_SHOWN)
  const topMinutes = apps[0]?.minutes ?? 0
  const judgments = today?.judgments
  const insight = today?.insights[0]

  return (
    <DetailsWindow
      open={open}
      onOpenChange={onOpenChange}
      title="Screen time"
      icon={Smartphone}
      iconClass="text-cyan"
      asOf={asOf}
      to="/stats/screen-time"
      search={search}
      linkLabel="Open Screen time"
    >
      <Section title="Today">
        {total === null ? (
          <p className="text-sm text-muted">No screen time data yet today.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat
                label="Today"
                value={formatMinutes(total)}
                over={limit !== null && total > limit}
                note={
                  today?.delta_minutes == null
                    ? null
                    : `${deltaLabel(today.delta_minutes)} vs. yesterday`
                }
              />
              <Stat
                label="Limit"
                value={limit === null ? '—' : formatMinutes(limit)}
                note={
                  limit === null
                    ? 'None set'
                    : total > limit
                      ? `${formatMinutes(total - limit)} over`
                      : `${formatMinutes(limit - total)} left`
                }
              />
              <Stat
                label="This week"
                value={thisWeek === null ? '—' : formatMinutes(thisWeek.average.total)}
                note={thisWeek === null ? null : `Average of ${countLabel(thisWeek.days, 'day')}`}
              />
              <Stat
                label="Last week"
                value={lastWeek === null ? '—' : formatMinutes(lastWeek.average.total)}
                note={lastWeek === null ? 'No data' : 'Average day'}
              />
            </div>
            {judgments !== undefined && (
              <ShareBar
                label="Today by kind"
                parts={[
                  {
                    key: 'useful',
                    name: 'Good',
                    minutes: judgments.useful ?? 0,
                    className: 'bg-data-good',
                  },
                  {
                    key: 'neutral',
                    name: 'Neutral',
                    minutes: judgments.neutral ?? 0,
                    className: 'bg-data-neutral',
                  },
                  {
                    key: 'waste',
                    name: 'Bad',
                    minutes: judgments.waste ?? 0,
                    className: 'bg-data-bad',
                  },
                ]}
              />
            )}
          </>
        )}
      </Section>

      {apps.length > 0 && (
        <Section title="Most used today">
          <ul className="flex flex-col gap-2.5">
            {apps.map((app) => (
              <li key={app.slug} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1">
                <span className="truncate text-sm text-ink">
                  {app.name} <span className="text-xs text-muted">{app.category_name}</span>
                </span>
                <span className="font-mono text-xs text-ink tabular-nums">
                  {formatMinutes(app.minutes)}
                </span>
                <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-raised">
                  <span
                    className={cn('block h-full rounded-full', JUDGMENT_BG[app.judgment])}
                    style={{ width: `${topMinutes > 0 ? (app.minutes / topMinutes) * 100 : 0}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {days !== null && (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Section title="Last 7 days">
              <Bars
                bars={dayBars}
                scale={barScale(dayBars, SCREEN_SCALE_MINUTES)}
                line={
                  limit === null ? null : { minutes: limit, label: `${formatMinutes(limit)} limit` }
                }
                size="detail"
                values
              />
            </Section>
            <Section title="Weekly average">
              <Bars
                bars={weekBars}
                scale={barScale(weekBars, SCREEN_SCALE_MINUTES)}
                size="detail"
                values
              />
            </Section>
          </div>
          <ScreenLegend />
        </>
      )}

      {insight !== undefined && (
        <Section title="Tip">
          <p className="text-sm text-ink">
            {insight.summary} <span className="text-muted">{insight.prescription}</span>
          </p>
        </Section>
      )}
    </DetailsWindow>
  )
}
