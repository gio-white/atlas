import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { HabitDayResult, HabitFreeze, HabitSpan, HabitSpanRow, HabitTarget } from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
import { FLAG_LOOK } from '@/lib/habitFlags'
import {
  cellAction,
  DAY_STATUS_LABEL,
  dateRangeLabel,
  ownDayFreeze,
  progressShare,
  type RowAction,
  reasonLine,
  rowActions,
  shortDay,
} from '@/lib/habits'
import {
  BAR_LEGEND,
  BAR_TONE,
  isoWeek,
  PACE_LABEL,
  paceSentence,
  SPAN_WORD,
  targetFigure,
  targetPeriodWord,
  weekBands,
} from '@/lib/habitsPage'
import { addDays } from '@/lib/timeBlocks'
import { cn } from '@/lib/utils'

import { DayBar } from './DayBar'
import { DayContextMenu, DayMenu } from './DayMenu'
import { FlagBadge, TIME_OF_DAY_ICON } from './HabitListPanel'
import { HabitMenu, type HabitMenuHandlers } from './HabitMenu'

/** Name, each day, and the target, in the same columns for the header and every row. The day
 * count comes from `--days`. */
const COLUMNS: Record<HabitSpan, string> = {
  week: 'sm:grid sm:grid-cols-[minmax(7.5rem,1fr)_repeat(var(--days),minmax(2.25rem,3.75rem))_minmax(6.5rem,8rem)] sm:items-center sm:gap-x-1.5',
  month:
    'sm:grid sm:grid-cols-[minmax(6.5rem,10rem)_repeat(var(--days),minmax(0,1fr))_minmax(5.5rem,7rem)] sm:items-center sm:gap-x-0',
}

/**
 * Two tints that alternate week by week in the Month view, so each week reads as one block.
 * The Week view has no tint.
 */
const BAND_TINT = ['bg-accent-strong/[0.08]', 'bg-cyan-strong/[0.07]']

/** Where a day sits in its week's band: round the band's outer corners and pad between weeks. */
function bandEdges(days: string[], index: number): string {
  const day = parseIsoDate(days[index]).getDay()
  return cn(
    (day === 1 || index === 0) && 'rounded-l-lg sm:ml-[3px]',
    (day === 0 || index === days.length - 1) && 'rounded-r-lg sm:mr-[3px]',
  )
}

/** The phone's Month view lays a habit's days out as a small calendar: one blank for each day
 * of the first week before the 1st, keyed by that day. */
function blanksBefore(first: string | undefined): string[] {
  if (first === undefined) return []
  const count = (parseIsoDate(first).getDay() + 6) % 7
  return Array.from({ length: count }, (_, index) => addDays(first, index - count))
}

const WEEKDAY_LETTERS = [
  ['mon', 'M'],
  ['tue', 'T'],
  ['wed', 'W'],
  ['thu', 'T'],
  ['fri', 'F'],
  ['sat', 'S'],
  ['sun', 'S'],
] as const

/**
 * The Habits page's main element: a week (Monday to Sunday) or a month for every habit shown,
 * each day a bar that fills with colour, and on the right the target with its pace. ‹ › and This
 * week / This month move; the Week / Month switch changes the span. In the Month view weeks
 * alternate between two soft tints. A bar up to today ticks a habit you tick, or opens that
 * day's menu.
 */
export function HabitCalendar({
  span,
  start,
  end,
  today,
  rows,
  freezes,
  search,
  filtered,
  steps,
  onStep,
  onSpan,
  isBusy,
  onToggle,
  onAction,
  handlers,
}: {
  span: HabitSpan
  start: string
  end: string
  today: string
  rows: HabitSpanRow[]
  freezes: HabitFreeze[]
  search: string
  /** The one habit the page is narrowed to, if any. */
  filtered: HabitSpanRow | null
  steps: { previous: string | null; next: string | null | undefined; current: boolean }
  onStep: (day: string | null) => void
  onSpan: (span: HabitSpan) => void
  isBusy: (slug: string, day: string) => boolean
  onToggle: (slug: string, result: HabitDayResult) => void
  onAction: (slug: string, day: string, action: RowAction) => void
  /** The habit menu's writes (right-click a habit's name). */
  handlers: HabitMenuHandlers
}) {
  const days = rows[0]?.days.map((result) => result.day) ?? []
  const bands = weekBands(days)
  const month = span === 'month'
  const style = { '--days': days.length } as CSSProperties
  const word = SPAN_WORD[span]
  return (
    <Glass
      as="section"
      variant="panel"
      radius={20}
      aria-labelledby="habits-calendar"
      className="relative flex min-w-0 flex-col gap-4 rounded-[20px] p-4 md:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2
            id="habits-calendar"
            className="flex shrink-0 items-center gap-2 text-base font-semibold whitespace-nowrap text-ink"
          >
            <CalendarDays className="size-5 shrink-0 text-accent" aria-hidden />
            {month ? 'Monthly calendar' : 'Weekly calendar'}
          </h2>
          <span className="min-w-0 truncate rounded-full bg-[var(--glass-fill-hover)] px-2.5 py-0.5 font-mono text-xs text-muted ring-1 ring-line ring-inset">
            {month
              ? parseIsoDate(start).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
              : dateRangeLabel(start, end)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SpanSwitch span={span} onSpan={onSpan} />
          <nav aria-label={word.label} className="flex items-center gap-1">
            <RoundButton label={`Previous ${span}`} onClick={() => onStep(steps.previous)}>
              <ChevronLeft className="size-4" aria-hidden />
            </RoundButton>
            <button
              type="button"
              disabled={steps.current}
              onClick={() => onStep(null)}
              className={cn(
                'h-9 rounded-full px-3.5 text-xs font-semibold motion-safe:transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                steps.current
                  ? 'bg-accent-strong/20 text-accent ring-1 ring-accent-strong/50 ring-inset'
                  : 'text-muted ring-1 ring-line ring-inset hover:text-ink',
              )}
            >
              {word.this}
            </button>
            <RoundButton
              label={`Next ${span}`}
              disabled={steps.next === undefined}
              onClick={() => steps.next !== undefined && onStep(steps.next)}
            >
              <ChevronRight className="size-4" aria-hidden />
            </RoundButton>
          </nav>
        </div>
      </div>

      {filtered !== null && (
        <p className="-mt-1 flex min-w-0 items-center gap-x-2 text-sm whitespace-nowrap text-muted">
          Showing{' '}
          <span className="min-w-0 truncate font-semibold text-ink">{filtered.habit.name}</span>
          <Link
            to={{ pathname: `/habit/${filtered.habit.slug}`, search }}
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-accent hover:underline focus-visible:underline focus-visible:outline-none"
          >
            Open habit page
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </p>
      )}

      <div key={`${span}:${start}`} className="habits-enter flex flex-col gap-2" style={style}>
        <div aria-hidden className={cn('grid grid-cols-7 gap-1 sm:px-3', COLUMNS[span])}>
          <span className="hidden text-[11px] font-semibold tracking-wider text-muted uppercase sm:block">
            Habit
          </span>
          {month && (
            // The phone shows the month as a calendar: one header of weekday letters.
            <span className="contents sm:hidden">
              {WEEKDAY_LETTERS.map(([key, letter]) => (
                <span key={key} className="text-center text-[11px] text-muted">
                  {letter}
                </span>
              ))}
            </span>
          )}
          {days.map((day, index) => (
            <DayHeader
              key={day}
              day={day}
              today={day === today}
              month={month}
              first={index === 0}
              band={month ? cn(BAND_TINT[bands[index] % 2], bandEdges(days, index)) : undefined}
            />
          ))}
          <span className="hidden text-right text-[11px] font-semibold tracking-wider text-muted uppercase sm:block">
            Target
          </span>
        </div>
        <ul aria-label={`Habits ${word.this.toLowerCase()}`} className="flex flex-col gap-2">
          {rows.map((row) => (
            <CalendarRow
              key={row.habit.slug}
              span={span}
              row={row}
              bands={bands}
              freezes={freezes}
              search={search}
              menu={{ day: today, selected: filtered?.habit.slug === row.habit.slug, handlers }}
              isBusy={(day) => isBusy(row.habit.slug, day)}
              onToggle={(result) => onToggle(row.habit.slug, result)}
              onAction={(day, action) => onAction(row.habit.slug, day, action)}
            />
          ))}
        </ul>
      </div>

      <ul
        aria-label="Legend"
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-muted"
      >
        {BAR_LEGEND.map((item) => (
          <li key={item.tone} className="flex items-center gap-1.5">
            <DayBar tone={item.tone} share={0.5} size="sm" />
            {item.label}
          </li>
        ))}
        {month && (
          <li className="flex items-center gap-1.5">
            <span className="flex" aria-hidden>
              <span className={cn('h-2.5 w-2.5 rounded-l-[4px]', BAND_TINT[0])} />
              <span className={cn('h-2.5 w-2.5 rounded-r-[4px]', BAND_TINT[1])} />
            </span>
            Weeks alternate tints
          </li>
        )}
      </ul>
    </Glass>
  )
}

/** Week · Month: a two-option switch with a lens that slides to the chosen one. */
function SpanSwitch({ span, onSpan }: { span: HabitSpan; onSpan: (span: HabitSpan) => void }) {
  return (
    <fieldset className="relative grid h-9 grid-cols-2 rounded-full p-0.5 ring-1 ring-line ring-inset">
      <legend className="sr-only">Show</legend>
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-accent-strong/20 ring-1 ring-accent-strong/50 ring-inset motion-safe:transition-transform motion-safe:duration-500',
          span === 'month' && 'translate-x-full',
        )}
      />
      {(['week', 'month'] as const).map((option) => (
        <label
          key={option}
          className={cn(
            'relative z-10 flex cursor-pointer items-center justify-center rounded-full px-3.5 text-xs font-semibold motion-safe:transition-colors motion-safe:duration-500 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent',
            span === option ? 'text-accent' : 'text-muted hover:text-ink',
          )}
        >
          <input
            type="radio"
            name="habits-span"
            value={option}
            checked={span === option}
            onChange={() => onSpan(option)}
            className="sr-only"
          />
          {SPAN_WORD[option].label}
        </label>
      ))}
    </fieldset>
  )
}

function RoundButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full text-muted ring-1 ring-line ring-inset motion-safe:transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function DayHeader({
  day,
  today,
  month,
  first,
  band,
}: {
  day: string
  today: boolean
  month: boolean
  /** The span's first day, which names its week even when it is not a Monday. */
  first: boolean
  band?: string
}) {
  const date = parseIsoDate(day)
  const weekday = date.toLocaleDateString('en-GB', { weekday: month ? 'narrow' : 'short' })
  const monday = date.getDay() === 1
  return (
    <span
      className={cn(
        'flex-col items-center py-1 text-[11px] leading-tight',
        month ? 'hidden sm:flex' : 'flex rounded-xl',
        band,
        today ? 'font-semibold text-accent' : 'text-muted',
        today && !month && 'bg-accent-strong/20 ring-1 ring-accent-strong/50 ring-inset',
      )}
    >
      {month && (
        <span className="h-3 text-[9px] font-semibold tracking-wide text-muted/80">
          {monday || first ? `W${isoWeek(day)}` : ''}
        </span>
      )}
      <span>{weekday}</span>
      <span
        className={cn(
          'font-semibold tabular-nums',
          month ? 'text-xs' : 'text-sm',
          today && month && 'rounded-full bg-accent-strong/25 px-1',
        )}
      >
        {date.getDate()}
      </span>
    </span>
  )
}

function CalendarRow({
  span,
  row,
  bands,
  freezes,
  search,
  menu,
  isBusy,
  onToggle,
  onAction,
}: {
  span: HabitSpan
  row: HabitSpanRow
  bands: number[]
  freezes: HabitFreeze[]
  search: string
  menu: { day: string; selected: boolean; handlers: HabitMenuHandlers }
  isBusy: (day: string) => boolean
  onToggle: (result: HabitDayResult) => void
  onAction: (day: string, action: RowAction) => void
}) {
  const { habit, days, target } = row
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  const month = span === 'month'
  const dayList = days.map((result) => result.day)
  return (
    <li
      aria-label={habit.name}
      className={cn(
        'flex flex-col gap-2 rounded-2xl bg-[var(--glass-inset)] p-2.5 ring-1 ring-line/70 ring-inset motion-safe:transition-[background-color,box-shadow] motion-safe:duration-500 sm:gap-y-0 sm:px-3 sm:py-1.5',
        COLUMNS[span],
        habit.flag && FLAG_LOOK[habit.flag].wash,
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2 sm:pr-2">
        <HabitMenu
          row={row}
          day={menu.day}
          freezes={freezes}
          selected={menu.selected}
          search={search}
          handlers={menu.handlers}
        >
          <Link
            to={{ pathname: `/habit/${habit.slug}`, search }}
            className="flex min-w-0 items-center gap-2.5 font-medium text-ink select-none [-webkit-touch-callout:none] motion-safe:transition-colors hover:text-accent focus-visible:text-accent focus-visible:outline-none data-[state=open]:text-accent"
          >
            <span
              className="relative grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--glass-fill-hover)] text-muted"
              aria-hidden
            >
              <Icon className="size-3.5" />
              <FlagBadge flag={habit.flag} />
            </span>
            <span className="truncate text-sm">{habit.name}</span>
          </Link>
        </HabitMenu>
        <TargetCell target={target} span={span} compact className="sm:hidden" />
      </div>
      <div className={cn('grid grid-cols-7 sm:contents', month ? 'gap-y-1' : 'gap-1')}>
        {month &&
          blanksBefore(dayList[0]).map((day) => (
            <span key={day} aria-hidden className="sm:hidden" />
          ))}
        {days.map((result, index) => (
          <Cell
            key={result.day}
            month={month}
            band={month ? cn(BAND_TINT[bands[index] % 2], bandEdges(dayList, index)) : undefined}
            name={habit.name}
            result={result}
            share={progressShare({ habit, result })}
            reason={reasonLine({ habit, result })}
            kind={cellAction(result, habit.rule.check)}
            actions={rowActions(
              result,
              ownDayFreeze(freezes, habit.slug, result.day) !== undefined,
            )}
            busy={isBusy(result.day)}
            onToggle={() => onToggle(result)}
            onAction={(action) => onAction(result.day, action)}
          />
        ))}
      </div>
      <TargetCell target={target} span={span} className="hidden sm:flex" />
    </li>
  )
}

const PACE_TONE: Record<HabitTarget['pace'], string> = {
  kept: 'bg-data-good/20 text-good ring-data-good/40',
  on_track: 'bg-data-good/10 text-good ring-data-good/25',
  behind: 'bg-accent-strong/15 text-accent ring-accent-strong/40',
  missed: 'bg-data-bad/15 text-bad ring-data-bad/35',
}

const PACE_BAR: Record<HabitTarget['pace'], string> = {
  kept: 'bg-data-good',
  on_track: 'bg-data-good',
  behind: 'bg-accent-strong',
  missed: 'bg-data-bad',
}

/** The target: "4/7", a small bar to the target with a tick where a steady pace would be by
 * now, and the pace in words. */
function TargetCell({
  target,
  span,
  compact = false,
  className,
}: {
  target: HabitTarget | null
  span: HabitSpan
  compact?: boolean
  className?: string
}) {
  if (target === null) {
    return <span className={cn('justify-end text-xs text-muted', className)}>Nothing due</span>
  }
  const filled = target.target === 0 ? 0 : Math.min(1, target.done / target.target)
  const expected = target.target === 0 ? 0 : Math.min(1, target.expected / target.target)
  const sentence = paceSentence(target, span)
  const pill = (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset motion-safe:transition-colors motion-safe:duration-500',
        PACE_TONE[target.pace],
      )}
    >
      {PACE_LABEL[target.pace]}
    </span>
  )
  if (compact) {
    return (
      <span title={sentence} className={cn('flex shrink-0 items-center gap-2', className)}>
        <span className="sr-only">{sentence}</span>
        <span aria-hidden className="font-mono text-xs font-semibold text-ink tabular-nums">
          {targetFigure(target)}
        </span>
        <span aria-hidden>{pill}</span>
      </span>
    )
  }
  return (
    <span title={sentence} className={cn('flex flex-col items-end gap-1 sm:pl-2', className)}>
      <span className="sr-only">{sentence}</span>
      <span aria-hidden className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold text-ink tabular-nums">
          {targetFigure(target)}
        </span>
        {pill}
      </span>
      <span aria-hidden className="flex w-full max-w-[7rem] items-center justify-end gap-1.5">
        {span === 'week' && target.period === 'month' && (
          <span className="shrink-0 text-[10px] leading-none text-muted">
            {targetPeriodWord(target, span)}
          </span>
        )}
        <span className="relative h-1 min-w-6 flex-1 rounded-full bg-line">
          <span
            className={cn(
              'absolute inset-y-0 left-0 rounded-full motion-safe:transition-[width,background-color] motion-safe:duration-700',
              PACE_BAR[target.pace],
            )}
            style={{ width: `${filled * 100}%` }}
          />
          {target.pace !== 'kept' && target.pace !== 'missed' && expected > 0 && (
            <span
              className="absolute -top-0.5 h-2 w-0.5 rounded-full bg-ink/70"
              style={{ left: `calc(${expected * 100}% - 1px)` }}
            />
          )}
        </span>
      </span>
    </span>
  )
}

function Cell({
  month,
  band,
  name,
  result,
  share,
  reason,
  kind,
  actions,
  busy,
  onToggle,
  onAction,
}: {
  month: boolean
  band?: string
  name: string
  result: HabitDayResult
  share: number
  reason: string | null
  kind: 'toggle' | 'menu' | 'none'
  actions: RowAction[]
  busy: boolean
  onToggle: () => void
  onAction: (action: RowAction) => void
}) {
  const label = `${name}, ${shortDay(result.day)}: ${DAY_STATUS_LABEL[result.status]}${
    reason === null ? '' : `, ${reason}`
  }`
  const bar = <DayBar tone={BAR_TONE[result.status]} share={share} size={month ? 'slim' : 'md'} />
  const box = cn(
    'flex w-full items-center motion-safe:transition-[filter,opacity] motion-safe:duration-300',
    month ? 'h-10 px-[3px] py-1 sm:h-10 sm:px-[1.5px]' : 'h-11 rounded-xl px-0.5 sm:h-10',
    band,
    busy && 'animate-pulse opacity-60',
    kind !== 'none' &&
      'cursor-pointer hover:brightness-125 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
  )
  if (kind === 'none') {
    return (
      <span className={box} title={label}>
        <span className="sr-only">{label}</span>
        {bar}
      </span>
    )
  }
  if (kind === 'toggle') {
    return (
      <DayContextMenu actions={actions} onAction={onAction} disabled={busy}>
        <button
          type="button"
          className={box}
          title={label}
          aria-label={label}
          aria-pressed={result.status === 'done'}
          disabled={busy}
          onClick={onToggle}
        >
          {bar}
        </button>
      </DayContextMenu>
    )
  }
  return (
    <DayContextMenu actions={actions} onAction={onAction} disabled={busy}>
      <DayMenu actions={actions} onAction={onAction} disabled={busy}>
        <button type="button" className={box} title={label} aria-label={label}>
          {bar}
        </button>
      </DayMenu>
    </DayContextMenu>
  )
}
