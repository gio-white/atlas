import { type CSSProperties, useId } from 'react'
import { MorphPill } from '@/components/glass/MorphPill'
import type { DayFigures } from '@/lib/api'
import {
  type HeatMeasure,
  heatLevel,
  MEASURES,
  monthDays,
  monthName,
  monthOf,
  WEEKDAYS,
  yearMonths,
} from '@/lib/calendar'
import { longDateLabel } from '@/lib/dates'
import { cn } from '@/lib/utils'

export type GridProps = {
  today: string
  picked: string
  /** The heat map's measure, or null when it is off. */
  measure: HeatMeasure | null
  figures: ReadonlyMap<string, DayFigures>
  onPick: (day: string) => void
  /** The day pointed at, for the line under the calendar; null when the pointer leaves. */
  onPoint: (day: string | null) => void
}

/** A day's name for screen readers, with its heat map figure: "Friday 18 …, 6 of 11 habits done". */
function dayName(day: string, measure: HeatMeasure | null, figures: DayFigures | undefined) {
  const parts = [longDateLabel(day)]
  if (measure !== null && figures !== undefined && heatLevel(measure, figures) !== null)
    parts.push(MEASURES[measure].long(figures))
  if (figures !== undefined && figures.sessions_planned > 0)
    parts.push(`${figures.sessions_planned} planned`)
  return parts.join(', ')
}

/**
 * The chosen day's highlight: the warm glass pill of the section tabs and switches, gliding to the
 * next day you choose. One per month drawn, so it never flies from a page that is sliding away.
 */
function PickedPill({ grid, month }: { grid: string; month: string }) {
  return <MorphPill layoutId={`picked-day-${grid}-${month}`} className="cal-picked" />
}

/**
 * One month, large: six weeks of glass wells, the days of the months beside it faded at the ends.
 * With a heat map on, each day takes its step of the colour and shows its number. A day with
 * sessions still to come has a small dot. `compact` is the same month in miniature, for the date's
 * small calendar: letters for weekdays and no numbers in the days.
 */
export function MonthGrid({
  month,
  today,
  picked,
  measure,
  figures,
  onPick,
  onPoint,
  compact = false,
}: GridProps & { month: string; compact?: boolean }) {
  const id = useId()
  const days = monthDays(month)
  // Tab reaches one day: the chosen one, or the 1st when that is in another month.
  const stop = days.includes(picked) ? picked : `${month}-01`
  const gap = compact ? 'gap-1' : 'gap-1.5 md:gap-2'
  return (
    <div className="flex h-full flex-col gap-1.5">
      <div className={cn('grid grid-cols-7', gap)} aria-hidden>
        {WEEKDAYS.map((weekday) => (
          <span key={weekday.id} className="text-center text-xs font-medium text-muted">
            {compact ? weekday.letter : weekday.short}
          </span>
        ))}
      </div>
      <div className={cn('grid min-h-0 flex-1 grid-cols-7 grid-rows-6 [--tap:0px]', gap)}>
        {days.map((day, index) => {
          const outside = monthOf(day) !== month
          const figure = figures.get(day)
          const level = measure === null || outside ? null : heatLevel(measure, figure)
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              data-outside={outside || undefined}
              data-level={level ?? undefined}
              tabIndex={day === stop ? 0 : -1}
              aria-label={dayName(day, measure, figure)}
              aria-pressed={day === picked}
              aria-current={day === today ? 'date' : undefined}
              onClick={() => onPick(day)}
              onPointerEnter={(event) => event.pointerType === 'mouse' && onPoint(day)}
              onPointerLeave={() => onPoint(null)}
              // The heat map washes in from the first day to the last.
              style={{ '--wave': `${index * 5}ms` } as CSSProperties}
              className={cn(
                'cal-day relative flex min-h-0 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl focus-visible:z-10',
                !compact && 'md:rounded-2xl',
              )}
            >
              {day === picked && <PickedPill grid={id} month={month} />}
              <span
                className={cn(
                  'relative inline-flex size-7 items-center justify-center rounded-full text-sm tabular-nums',
                  !compact && 'md:text-base',
                  day === today && 'bead text-white',
                )}
              >
                {Number(day.slice(8))}
              </span>
              {/* The figure's line is always there on wide screens, so numbers never move. */}
              {!compact && (
                <span className="relative hidden h-4 text-2xs whitespace-nowrap tabular-nums md:block">
                  {measure !== null && level !== null && figure !== undefined
                    ? MEASURES[measure].short(figure)
                    : ''}
                </span>
              )}
              {figure !== undefined && figure.sessions_planned > 0 && !outside && (
                <span
                  className={cn(
                    'absolute rounded-full bg-accent-strong',
                    compact
                      ? 'top-1 right-1 size-1'
                      : 'bottom-1 left-1/2 size-1.5 -translate-x-1/2 md:top-2.5 md:right-2.5 md:bottom-auto md:left-auto md:translate-x-0',
                  )}
                  aria-hidden
                />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Twelve small months. A day opens beside the calendar; a month's name opens that month. */
export function YearGrid({
  year,
  today,
  picked,
  measure,
  figures,
  onPick,
  onPoint,
  onMonth,
}: GridProps & { year: string; onMonth: (month: string) => void }) {
  const id = useId()
  const stop = picked.startsWith(year) ? picked : `${year}-01-01`
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3 lg:h-full lg:grid-cols-4 lg:content-between">
      {yearMonths(year).map((month) => (
        <section
          key={month}
          className="flex min-w-0 flex-col gap-1.5"
          aria-label={monthName(month)}
        >
          <button
            type="button"
            onClick={() => onMonth(month)}
            className={cn(
              'self-start rounded-lg px-1 text-sm font-semibold hover:text-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
              month === monthOf(today) ? 'text-accent' : 'text-ink',
            )}
          >
            {monthName(month)}
          </button>
          <div className="grid grid-cols-7 gap-[3px] [--tap:0px]">
            {monthDays(month).map((day) => {
              if (monthOf(day) !== month)
                return <span key={day} className="aspect-square" aria-hidden />
              const figure = figures.get(day)
              const level = measure === null ? null : heatLevel(measure, figure)
              return (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  data-level={level ?? undefined}
                  tabIndex={day === stop ? 0 : -1}
                  aria-label={dayName(day, measure, figure)}
                  aria-pressed={day === picked}
                  aria-current={day === today ? 'date' : undefined}
                  onClick={() => onPick(day)}
                  onPointerEnter={(event) => event.pointerType === 'mouse' && onPoint(day)}
                  onPointerLeave={() => onPoint(null)}
                  className="cal-day cal-day-small relative flex aspect-square min-w-0 items-center justify-center rounded-md text-2xs leading-none tabular-nums focus-visible:z-10 aria-pressed:z-10"
                >
                  {day === picked && <PickedPill grid={id} month={year} />}
                  <span className="relative">{Number(day.slice(8))}</span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
