import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { BlockEmpty, HomeBlock } from '@/components/home/HomeBlock'
import { PageError, PageLoading } from '@/components/PageState'
import { type BarPart, type DayBar, DayBars } from '@/components/stats/Bars'
import { Button } from '@/components/ui/button'
import { ApiError, getThisWeek, type ThisWeek, type WeekDay, type WeekNumbers } from '@/lib/api'
import { useShell } from '@/lib/asOf'
import { weekdayLabel } from '@/lib/dates'
import { formatMinutes, formatPercent } from '@/lib/format'
import { viewKey } from '@/lib/pageViews'
import { formatClock } from '@/lib/sleep'
import {
  clockChange,
  countChange,
  minutesChange,
  shareChange,
  weekRangeLine,
  weekSteps,
  weekTitle,
} from '@/lib/thisWeek'
import { addDays } from '@/lib/timeBlocks'
import { cn, todayIso } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

/**
 * Prism → This week: one Monday–Sunday week in five cards, each with one figure, its change from
 * the same days of the week before, its seven days, and the rest folded below. The week is the one holding the shell's `?on=` date, counted up to that day.
 */
export function ThisWeekPage() {
  const { asOf } = useShell()
  const [params, setParams] = useSearchParams()
  const [week, setWeek] = useRememberedView<ThisWeek>(viewKey.week(asOf))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getThisWeek(asOf)
      .then((next) => {
        if (!cancelled) {
          setWeek(next)
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof ApiError ? caught.message : 'Couldn’t load this week.')
      })
    return () => {
      cancelled = true
    }
  }, [asOf, setWeek])

  if (error !== null) return <PageError message={error} />
  if (week === null) return <PageLoading />

  const today = todayIso()
  const steps = weekSteps(week.week_start, today)
  const search = params.toString()

  function goTo(on: string | null) {
    const next = new URLSearchParams(params)
    if (on === null) next.delete('on')
    else next.set('on', on)
    setParams(next)
  }

  const { current: now, previous: before } = week
  // Seven places, Monday to Sunday; a day still to come keeps an empty one.
  const byDay = new Map(week.days.map((day) => [day.day, day]))
  const bars = (read: (day: WeekDay) => { text: string; parts: BarPart[] }): DayBar[] =>
    Array.from({ length: 7 }, (_, index) => {
      const date = addDays(week.week_start, index)
      const day = byDay.get(date)
      const name = weekdayLabel(date)
      if (day === undefined) return { day: date, name, label: `${name}: still to come`, parts: [] }
      const { text, parts } = read(day)
      return { day: date, name, label: `${name}: ${text}`, parts }
    })
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <header className="flex flex-col gap-0.5">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            {weekTitle(week.week_start, today)}
          </h2>
          <p className="text-sm text-muted">
            {weekRangeLine(week.week_start, week.as_of, week.complete)}
          </p>
        </header>
        <nav aria-label="Week" className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Previous week"
            onClick={() => goTo(steps.previous)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Next week"
            disabled={steps.next === undefined}
            onClick={() => steps.next !== undefined && goTo(steps.next)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      </div>
      {/* Kept in place for a finished week too (hidden), so the cards don't jump as you page. */}
      <p
        className={cn('-mt-3 text-xs text-muted', week.complete && 'invisible')}
        aria-hidden={week.complete || undefined}
      >
        Compared with the same days last week.
      </p>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-6">
        <WeekFigure
          title="Quests"
          to="/quests"
          search={search}
          className="xl:col-span-3"
          figure={now.sessions_total === 0 ? '—' : `${now.sessions_kept} of ${now.sessions_total}`}
          caption="Sessions kept"
          change={
            before.sessions_total === 0
              ? null
              : `Last week ${before.sessions_kept} of ${before.sessions_total}`
          }
          bars={bars((day) => ({
            text:
              day.sessions_total === 0
                ? 'no sessions'
                : `${day.sessions_kept} of ${day.sessions_total} sessions kept`,
            parts: doneParts(day.sessions_kept, day.sessions_total),
          }))}
        >
          <Numbers>
            <NumberRow
              label="Tasks completed"
              value={String(now.tasks_completed)}
              change={countChange(now.tasks_completed, before.tasks_completed)}
            />
            <NumberRow
              label="Milestones completed"
              value={String(now.milestones_completed)}
              change={countChange(now.milestones_completed, before.milestones_completed)}
            />
          </Numbers>
        </WeekFigure>

        <WeekFigure
          title="Habits"
          to="/habits"
          search={search}
          className="xl:col-span-3"
          figure={formatPercent(now.habits_kept_share)}
          caption="Habits kept"
          change={shareChange(now.habits_kept_share, before.habits_kept_share)}
          bars={bars((day) => ({
            text:
              day.habits_total === 0
                ? 'nothing scheduled'
                : `${day.habits_done} of ${day.habits_total} done`,
            parts: doneParts(day.habits_done, day.habits_total),
          }))}
        >
          {week.habits.length === 0 ? (
            <BlockEmpty>No habits yet.</BlockEmpty>
          ) : (
            <ul className="flex flex-col gap-2.5 text-sm">
              {week.habits.map((row) => (
                <li key={row.slug} className="flex items-baseline justify-between gap-3">
                  <Link
                    to={{ pathname: `/habit/${row.slug}`, search }}
                    className="min-w-0 truncate text-ink hover:text-accent"
                  >
                    {row.name}
                  </Link>
                  {/* Its part of Habits kept: Done, capped, over what was due so far. */}
                  <span className="shrink-0 text-muted tabular-nums">
                    {row.target === 0 ? '—' : `${row.done} of ${row.target}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </WeekFigure>

        <WeekFigure
          title="Sleep"
          to="/prism/sleep"
          search={search}
          className="xl:col-span-2"
          empty={now.sleep_nights === 0 ? 'No sleep data this week.' : undefined}
          figure={formatMinutes(now.sleep_average_minutes)}
          caption="A night, on average"
          change={minutesChange(now.sleep_average_minutes, before.sleep_average_minutes)}
          bars={bars((day) => ({
            text: day.sleep_minutes === null ? 'no data' : formatMinutes(day.sleep_minutes),
            parts:
              day.sleep_minutes === null
                ? []
                : [{ key: 'asleep', value: day.sleep_minutes, className: 'bg-blue' }],
          }))}
        >
          <Numbers>
            <NumberRow
              label="Bedtime"
              value={formatClock(now.sleep_average_bedtime)}
              change={clockChange(now.sleep_average_bedtime, before.sleep_average_bedtime)}
            />
            <NumberRow
              label="Wake time"
              value={formatClock(now.sleep_average_wake)}
              change={clockChange(now.sleep_average_wake, before.sleep_average_wake)}
            />
            <NumberRow label="Missing nights" value={String(now.sleep_missing_nights)} />
          </Numbers>
        </WeekFigure>

        <WeekFigure
          title="Screen time"
          to="/prism/screen-time"
          search={search}
          className="xl:col-span-2"
          empty={now.screen_total === null ? 'No screen time data this week.' : undefined}
          figure={formatMinutes(now.screen_daily_average)}
          caption="A day, on average"
          change={minutesChange(now.screen_daily_average, before.screen_daily_average)}
          bars={bars((day) => {
            const total = day.screen_good + day.screen_neutral + day.screen_bad
            return {
              text: total === 0 ? 'no data' : formatMinutes(total),
              parts: SPLIT.map((part) => ({
                key: part.key,
                value: day[part.key],
                className: part.bar,
              })),
            }
          })}
        >
          <Numbers>
            <NumberRow
              label="Total"
              value={formatMinutes(now.screen_total)}
              change={minutesChange(now.screen_total, before.screen_total)}
            />
            <NumberRow
              label="Score"
              value={now.screen_score === null ? '—' : String(now.screen_score)}
              change={countChange(now.screen_score, before.screen_score)}
            />
          </Numbers>
          <ScreenSplit numbers={now} />
        </WeekFigure>

        <WeekFigure
          title="Library"
          to="/library"
          search={search}
          className="md:col-span-2 xl:col-span-2"
          figure={String(now.titles_finished)}
          caption={now.titles_finished === 1 ? 'Title finished' : 'Titles finished'}
          change={countChange(now.titles_finished, before.titles_finished)}
          bars={bars((day) => ({
            text: `${day.titles_finished} finished`,
            parts: [{ key: 'finished', value: day.titles_finished, className: 'bg-done' }],
          }))}
        />
      </div>
    </div>
  )
}

/** Done out of what was due, as a full part and a quiet one. */
function doneParts(done: number, total: number) {
  return [
    { key: 'done', value: done, className: 'bg-done' },
    { key: 'open', value: total - done, className: 'bg-[var(--quiet-fill-hover)]' },
  ]
}

/** One card: the figure the week comes down to, its change, the seven days, and the other
 * numbers folded below. */
function WeekFigure({
  title,
  to,
  search,
  figure,
  caption,
  change,
  bars,
  empty,
  className,
  children,
}: {
  title: string
  to: string
  search: string
  figure: string
  caption: string
  change: string | null
  bars: DayBar[]
  /** Shown instead of everything else when the week has no data here. */
  empty?: string
  className?: string
  children?: ReactNode
}) {
  return (
    <HomeBlock
      id={`week-${title.toLowerCase().replace(' ', '-')}`}
      title={title}
      to={to}
      search={search}
      className={className}
    >
      {empty !== undefined ? (
        <BlockEmpty>{empty}</BlockEmpty>
      ) : (
        <>
          <div className="flex flex-col gap-4">
            <div>
              <p className="font-display text-3xl font-semibold tracking-tight text-ink tabular-nums">
                {figure}
              </p>
              <p className="mt-1 text-sm text-muted">
                {change === null ? caption : `${caption} · ${change}`}
              </p>
            </div>
            <DayBars days={bars} label={`${title}, each day`} />
          </div>
          {children !== undefined && (
            <details className="group mt-auto border-t border-line pt-3">
              <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden
                  className="size-4 group-open:rotate-90 motion-safe:transition-transform"
                />
                Details
              </summary>
              <div className="flex flex-col gap-3 pt-3">{children}</div>
            </details>
          )}
        </>
      )}
    </HomeBlock>
  )
}

function Numbers({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-2.5 text-sm">{children}</dl>
}

function NumberRow({
  label,
  value,
  change = null,
}: {
  label: string
  value: string
  change?: string | null
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-semibold tabular-nums text-ink">{value}</dd>
      {change !== null && (
        <dd className="col-span-2 text-right text-xs text-muted sm:col-span-1 sm:col-start-2">
          {change}
        </dd>
      )}
    </div>
  )
}

const SPLIT = [
  { key: 'screen_good', label: 'Good', bar: 'bg-data-good' },
  { key: 'screen_neutral', label: 'Neutral', bar: 'bg-data-neutral' },
  { key: 'screen_bad', label: 'Bad', bar: 'bg-data-bad' },
] as const

/** The week's Good / Neutral / Bad minutes as one bar with a legend. */
function ScreenSplit({ numbers }: { numbers: WeekNumbers }) {
  const parts = SPLIT.map((part) => ({ ...part, minutes: numbers[part.key] ?? 0 }))
  const total = parts.reduce((sum, part) => sum + part.minutes, 0)
  if (total <= 0) return null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-2 overflow-hidden rounded-full bg-raised" aria-hidden>
        {parts.map((part) => (
          <div
            key={part.key}
            className={part.bar}
            style={{ width: `${(part.minutes / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map((part) => (
          <li key={part.key} className="inline-flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${part.bar}`} aria-hidden />
            {part.label} {formatMinutes(part.minutes)}
          </li>
        ))}
      </ul>
    </div>
  )
}
