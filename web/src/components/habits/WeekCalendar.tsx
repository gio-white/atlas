import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { HabitDayResult, HabitFreeze, HabitsWeekRow, HabitWeekTarget } from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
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
  PACE_LABEL,
  paceSentence,
  targetFigure,
  targetPeriodWord,
} from '@/lib/habitsPage'
import { cn } from '@/lib/utils'

import { DayBar } from './DayBar'
import { DayMenu } from './DayMenu'
import { TIME_OF_DAY_ICON } from './HabitListPanel'

/** Name, seven days, and the target, in the same columns for the header and every row. */
const COLUMNS =
  'sm:grid sm:grid-cols-[minmax(7.5rem,1fr)_repeat(7,minmax(2.25rem,3.75rem))_minmax(6.5rem,8rem)] sm:items-center sm:gap-x-1.5'

/**
 * The Habits page's main element: Monday to Sunday for every habit shown, each day a bar that
 * fills with colour, and on the right the week's target with its pace. ‹ › and This week move
 * between weeks. A bar up to today ticks a habit you tick, or opens that day's menu.
 */
export function WeekCalendar({
  weekStart,
  weekEnd,
  today,
  rows,
  freezes,
  search,
  filtered,
  steps,
  onWeek,
  isBusy,
  onToggle,
  onAction,
}: {
  weekStart: string
  weekEnd: string
  today: string
  rows: HabitsWeekRow[]
  freezes: HabitFreeze[]
  search: string
  /** The one habit the page is narrowed to, if any. */
  filtered: HabitsWeekRow | null
  steps: { previous: string | null; next: string | null | undefined; current: boolean }
  onWeek: (day: string | null) => void
  isBusy: (slug: string, day: string) => boolean
  onToggle: (slug: string, result: HabitDayResult) => void
  onAction: (slug: string, day: string, action: RowAction) => void
}) {
  const days = rows[0]?.days.map((result) => result.day) ?? weekDays(weekStart)
  return (
    <Glass
      as="section"
      variant="panel"
      radius={20}
      aria-labelledby="habits-calendar"
      className="relative flex min-w-0 flex-col gap-4 rounded-[20px] p-4 md:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2
            id="habits-calendar"
            className="flex items-center gap-2 text-base font-semibold text-ink"
          >
            <CalendarDays className="size-5 shrink-0 text-accent" aria-hidden />
            Weekly calendar
          </h2>
          <span className="rounded-full bg-[var(--glass-fill-hover)] px-2.5 py-0.5 font-mono text-xs text-muted ring-1 ring-line ring-inset">
            {dateRangeLabel(weekStart, weekEnd)}
          </span>
        </div>
        <nav aria-label="Week" className="flex items-center gap-1">
          <WeekButton label="Previous week" onClick={() => onWeek(steps.previous)}>
            <ChevronLeft className="size-4" aria-hidden />
          </WeekButton>
          <button
            type="button"
            disabled={steps.current}
            onClick={() => onWeek(null)}
            className={cn(
              'h-9 rounded-full px-3.5 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
              steps.current
                ? 'bg-accent-strong/20 text-accent ring-1 ring-accent-strong/50 ring-inset'
                : 'text-muted ring-1 ring-line ring-inset hover:text-ink',
            )}
          >
            This week
          </button>
          <WeekButton
            label="Next week"
            disabled={steps.next === undefined}
            onClick={() => steps.next !== undefined && onWeek(steps.next)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </WeekButton>
        </nav>
      </div>

      {filtered !== null && (
        <p className="-mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
          Showing <span className="font-semibold text-ink">{filtered.habit.name}</span>
          <Link
            to={{ pathname: `/habit/${filtered.habit.slug}`, search }}
            className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline focus-visible:underline focus-visible:outline-none"
          >
            Open habit page
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </p>
      )}

      <div className="flex flex-col gap-2">
        <div aria-hidden className={cn('grid grid-cols-7 gap-1 px-0 sm:px-3', COLUMNS)}>
          <span className="hidden text-[11px] font-semibold tracking-wider text-muted uppercase sm:block">
            Habit
          </span>
          {days.map((day) => (
            <DayHeader key={day} day={day} today={day === today} />
          ))}
          <span className="hidden text-right text-[11px] font-semibold tracking-wider text-muted uppercase sm:block">
            Target
          </span>
        </div>
        <ul aria-label="Habits this week" className="flex flex-col gap-2">
          {rows.map((row) => (
            <CalendarRow
              key={row.habit.slug}
              row={row}
              freezes={freezes}
              search={search}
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
      </ul>
    </Glass>
  )
}

function weekDays(monday: string): string[] {
  const start = parseIsoDate(monday)
  return Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
  })
}

function WeekButton({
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
      className="grid size-9 place-items-center rounded-full text-muted ring-1 ring-line ring-inset hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function DayHeader({ day, today }: { day: string; today: boolean }) {
  const date = parseIsoDate(day)
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short' })
  return (
    <span
      className={cn(
        'flex flex-col items-center rounded-xl py-1 text-[11px] leading-tight',
        today
          ? 'bg-accent-strong/20 font-semibold text-accent ring-1 ring-accent-strong/50 ring-inset'
          : 'text-muted',
      )}
    >
      <span>{weekday}</span>
      <span className="text-sm font-semibold tabular-nums">{date.getDate()}</span>
    </span>
  )
}

function CalendarRow({
  row,
  freezes,
  search,
  isBusy,
  onToggle,
  onAction,
}: {
  row: HabitsWeekRow
  freezes: HabitFreeze[]
  search: string
  isBusy: (day: string) => boolean
  onToggle: (result: HabitDayResult) => void
  onAction: (day: string, action: RowAction) => void
}) {
  const { habit, days, target } = row
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  return (
    <li
      aria-label={habit.name}
      className={cn(
        'flex flex-col gap-2 rounded-2xl bg-[var(--glass-inset)] p-2.5 ring-1 ring-line/70 ring-inset sm:gap-y-0 sm:px-3 sm:py-1.5',
        COLUMNS,
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <Link
          to={{ pathname: `/habit/${habit.slug}`, search }}
          className="flex min-w-0 items-center gap-2.5 font-medium text-ink hover:text-accent focus-visible:text-accent focus-visible:outline-none"
        >
          <span
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--glass-fill-hover)] text-muted"
            aria-hidden
          >
            <Icon className="size-3.5" />
          </span>
          <span className="truncate text-sm">{habit.name}</span>
        </Link>
        <TargetCell target={target} compact className="sm:hidden" />
      </div>
      <div className="grid grid-cols-7 gap-1 sm:contents">
        {days.map((result) => (
          <Cell
            key={result.day}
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
      <TargetCell target={target} className="hidden sm:flex" />
    </li>
  )
}

const PACE_TONE: Record<HabitWeekTarget['pace'], string> = {
  kept: 'bg-data-good/20 text-good ring-data-good/40',
  on_track: 'bg-data-good/10 text-good ring-data-good/25',
  behind: 'bg-accent-strong/15 text-accent ring-accent-strong/40',
  missed: 'bg-data-bad/15 text-bad ring-data-bad/35',
}

const PACE_BAR: Record<HabitWeekTarget['pace'], string> = {
  kept: 'bg-data-good',
  on_track: 'bg-data-good',
  behind: 'bg-accent-strong',
  missed: 'bg-data-bad',
}

/** The week's target: "4/7", a small bar to the target with a tick where a steady pace would
 * be by now, and the pace in words. */
function TargetCell({
  target,
  compact = false,
  className,
}: {
  target: HabitWeekTarget | null
  compact?: boolean
  className?: string
}) {
  if (target === null) {
    return <span className={cn('justify-end text-xs text-muted', className)}>Nothing due</span>
  }
  const filled = target.target === 0 ? 0 : Math.min(1, target.done / target.target)
  const expected = target.target === 0 ? 0 : Math.min(1, target.expected / target.target)
  const pill = (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset',
        PACE_TONE[target.pace],
      )}
    >
      {PACE_LABEL[target.pace]}
    </span>
  )
  if (compact) {
    return (
      <span
        title={paceSentence(target)}
        className={cn('flex shrink-0 items-center gap-2', className)}
      >
        <span className="sr-only">{paceSentence(target)}</span>
        <span aria-hidden className="font-mono text-xs font-semibold text-ink tabular-nums">
          {targetFigure(target)}
        </span>
        <span aria-hidden>{pill}</span>
      </span>
    )
  }
  return (
    <span title={paceSentence(target)} className={cn('flex flex-col items-end gap-1', className)}>
      <span className="sr-only">{paceSentence(target)}</span>
      <span aria-hidden className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold text-ink tabular-nums">
          {targetFigure(target)}
        </span>
        {pill}
      </span>
      <span aria-hidden className="relative h-1 w-full max-w-[7rem] rounded-full bg-line">
        <span
          className={cn('absolute inset-y-0 left-0 rounded-full', PACE_BAR[target.pace])}
          style={{ width: `${filled * 100}%` }}
        />
        {target.pace !== 'kept' && target.pace !== 'missed' && expected > 0 && (
          <span
            className="absolute -top-0.5 h-2 w-0.5 rounded-full bg-ink/70"
            style={{ left: `calc(${expected * 100}% - 1px)` }}
          />
        )}
      </span>
      {target.period === 'month' && (
        <span aria-hidden className="text-[10px] text-muted">
          {targetPeriodWord(target)}
        </span>
      )}
    </span>
  )
}

function Cell({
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
  const bar = <DayBar tone={BAR_TONE[result.status]} share={share} />
  const box = cn(
    'flex h-11 w-full items-center rounded-xl px-0.5 sm:h-10',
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
    )
  }
  return (
    <DayMenu actions={actions} onAction={onAction} disabled={busy}>
      <button type="button" className={box} title={label} aria-label={label}>
        {bar}
      </button>
    </DayMenu>
  )
}
