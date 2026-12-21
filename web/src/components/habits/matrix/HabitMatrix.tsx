import { ChevronLeft, ChevronRight, Flame } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'

import type { HabitDayResult, HabitFreeze, HabitSpan, HabitSpanRow } from '@/lib/api'
import { parseIsoDate } from '@/lib/dates'
import { FLAG_LOOK } from '@/lib/habitFlags'
import { type PaintMode, paintChanges, paintModeFor, stepsBetween } from '@/lib/habitMatrix'
import {
  cellAction,
  DAY_STATUS_LABEL,
  dateRangeLabel,
  ownDayFreeze,
  type RowAction,
  reasonLine,
  rowActions,
  shortDay,
  shortStreak,
} from '@/lib/habits'
import { SPAN_WORD } from '@/lib/habitsPage'
import { FADE, PAINT_STAGGER_MS, SPRING_PILL, SPRING_SOFT } from '@/lib/motion'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

import { FlagBadge, TIME_OF_DAY_ICON } from '../HabitBadges'
import { HabitMenu, type HabitMenuHandlers } from '../HabitMenu'
import { BottomSheet } from './BottomSheet'
import { DayNode } from './DayNode'
import { HabitDetailPane } from './HabitDetailPane'
import { TargetRing } from './TargetRing'
import { useSheen } from './useSheen'

/** Name, each day, and the target ring: the same columns for the header and every row (rows
 * are subgrids). The day count comes from `--days`. */
const COLUMNS: Record<HabitSpan, string> = {
  week: 'minmax(13rem,1fr) repeat(var(--days),minmax(2.75rem,5.5rem)) 5.5rem',
  month: 'minmax(11rem,14rem) repeat(var(--days),minmax(0,1fr)) 4.25rem',
}

/** Changing the period or the span: the new matrix slides in from the side it comes from,
 * with a light blur, while the old one leaves the other way. */
const GLIDE: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: 24 * direction, filter: 'blur(6px)' }),
  center: { opacity: 1, x: 0, filter: 'blur(0px)' },
  exit: (direction: number) => ({ opacity: 0, x: -24 * direction, filter: 'blur(6px)' }),
}
const GLIDE_REDUCED: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1 },
  exit: { opacity: 0 },
}

type Stroke = {
  slug: string
  row: number
  mode: PaintMode
  days: HabitDayResult[]
  kinds: ('toggle' | 'menu' | 'none')[]
  start: number
  last: number
  /** Still waiting to know whether a touch is a tap, a drag, or a long press. */
  pending: boolean
  touched: Map<number, HabitDayResult>
  timers: ReturnType<typeof setTimeout>[]
}

export type MatrixPaint = {
  preview: (slug: string, result: HabitDayResult, mode: PaintMode) => void
  commit: (slug: string, results: HabitDayResult[], mode: PaintMode) => void
}

/**
 * The Habits page's main element (docs/domain/habits.md, Screens): the week (or month) as a
 * matrix of Liquid Glass rows, one per habit. Each day is a pill in a recessed track; Done is a
 * lit peach pill with a check, and Done days next to each other glow as one. A glass column
 * runs down over today. On the right, a ring fills to the target.
 *
 * Tap a day to tick it, or press and drag along a row to paint (or clear) several days. Click a
 * habit's name or the blank part of its row to open its detail under the row (a bottom sheet on
 * a phone); the other rows dim. Arrow keys move between days and rows, Space or Enter ticks,
 * Enter on a name opens its detail, Esc closes it. Right-click a name or a day for its menu.
 */
export function HabitMatrix({
  span,
  start,
  end,
  today,
  rows,
  freezes,
  search,
  steps,
  onStep,
  onSpan,
  isBusy,
  onToggle,
  onAction,
  paint,
  handlers,
  open,
  onOpen,
  onEdit,
  onArchive,
  onChanged,
}: {
  span: HabitSpan
  start: string
  end: string
  today: string
  rows: HabitSpanRow[]
  freezes: HabitFreeze[]
  search: string
  steps: { previous: string | null; next: string | null | undefined; current: boolean }
  onStep: (day: string | null) => void
  onSpan: (span: HabitSpan) => void
  isBusy: (slug: string, day: string) => boolean
  onToggle: (slug: string, result: HabitDayResult) => void
  onAction: (slug: string, day: string, action: RowAction) => void
  paint: MatrixPaint
  handlers: HabitMenuHandlers
  /** The habit whose detail is open, if any. */
  open: string | null
  onOpen: (slug: string | null) => void
  onEdit: (slug: string) => void
  onArchive: (slug: string) => void
  onChanged: () => Promise<void>
}) {
  const reduce = useReducedMotion()
  const wide = useMediaQuery('(min-width: 640px)')
  const days = rows[0]?.days.map((result) => result.day) ?? []
  const month = span === 'month'
  const todayIndex = days.indexOf(today)
  const word = SPAN_WORD[span]
  const direction = useGlideDirection(span, start)
  const gridRef = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState({ row: 0, col: Math.max(0, todayIndex) })
  const stroke = useRef<Stroke | null>(null)
  const sheen = useSheen<HTMLDivElement>()
  const openRow = rows.find((row) => row.habit.slug === open) ?? null

  // Grid rows: the header, then each habit, with its drawer right under it when open.
  let line = 2
  const placed = rows.map((row) => {
    const at = line
    line += row.habit.slug === open && wide ? 2 : 1
    return at
  })
  const lines = line - 1
  // The column over today runs from the header to the last row, broken around an open drawer.
  const openAt = rows.findIndex((row) => row.habit.slug === open)
  const spans: [number, number][] =
    openAt >= 0 && wide
      ? ([
          [1, placed[openAt]],
          [placed[openAt] + 2, lines],
        ].filter(([from, to]) => to >= from) as [number, number][])
      : [[1, lines]]

  function focusCell(row: number, col: number) {
    const target = gridRef.current?.querySelector<HTMLElement>(
      `[data-row="${row}"][data-col="${col}"]`,
    )
    target?.focus()
  }

  function onCellKey(event: KeyboardEvent<HTMLElement>) {
    const row = Number(event.currentTarget.dataset.row)
    const col = Number(event.currentTarget.dataset.col)
    if (Number.isNaN(row) || Number.isNaN(col)) return
    const last = days.length - 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [row, Math.max(-1, col - 1)],
      ArrowRight: [row, Math.min(last, col + 1)],
      ArrowUp: [Math.max(0, row - 1), col],
      ArrowDown: [Math.min(rows.length - 1, row + 1), col],
      Home: [row, -1],
      End: [row, last],
    }
    const move = moves[event.key]
    if (move !== undefined) {
      event.preventDefault()
      setCursor({ row: move[0], col: move[1] })
      focusCell(move[0], move[1])
      return
    }
    if (event.key === 'Escape' && open !== null) {
      event.preventDefault()
      const index = rows.findIndex((item) => item.habit.slug === open)
      onOpen(null)
      if (index >= 0) requestAnimationFrame(() => focusCell(index, -1))
    }
  }

  // A paint stroke: press a day, drag along its row. Mouse paints on press; a touch waits to
  // see a drag (or a lift, which ticks the one day) so a long press can still open the menu.
  function paintAt(current: Stroke, col: number) {
    if (current.touched.has(col)) return
    const result = current.days[col]
    if (result === undefined || current.kinds[col] !== 'toggle') return
    if (!paintChanges(current.mode, result)) return
    current.touched.set(col, result)
    paint.preview(current.slug, result, current.mode)
  }

  function endStroke(commit: boolean) {
    const current = stroke.current
    stroke.current = null
    window.removeEventListener('pointermove', onStrokeMove)
    window.removeEventListener('pointerup', onStrokeUp)
    window.removeEventListener('pointercancel', onStrokeCancel)
    if (current === null) return
    if (commit && current.pending) paintAt(current, current.start)
    const wait = current.timers.length * PAINT_STAGGER_MS
    // Let staggered pops land before saving the stroke.
    setTimeout(() => {
      for (const timer of current.timers) clearTimeout(timer)
      if (current.touched.size > 0) {
        paint.commit(current.slug, [...current.touched.values()], current.mode)
      }
    }, wait)
  }

  function onStrokeMove(event: globalThis.PointerEvent) {
    const current = stroke.current
    if (current === null) return
    const cell = document
      .elementFromPoint?.(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-row][data-col]')
    if (!cell) return
    const row = Number(cell.dataset.row)
    const col = Number(cell.dataset.col)
    if (row !== current.row || col < 0 || col === current.last) return
    if (current.pending) {
      current.pending = false
      paintAt(current, current.start)
    }
    const between = stepsBetween(current.last, col)
    current.last = col
    between.forEach((index, order) => {
      if (order === 0 || reduce) paintAt(current, index)
      else current.timers.push(setTimeout(() => paintAt(current, index), order * PAINT_STAGGER_MS))
    })
  }

  function onStrokeUp() {
    endStroke(true)
  }

  function onStrokeCancel() {
    const current = stroke.current
    if (current?.pending) current.touched.clear()
    endStroke(current !== null && !current.pending)
  }

  function startStroke(
    rowIndex: number,
    row: HabitSpanRow,
    col: number,
    event: PointerEvent<HTMLButtonElement>,
  ) {
    if (stroke.current !== null) endStroke(true)
    const result = row.days[col]
    const next: Stroke = {
      slug: row.habit.slug,
      row: rowIndex,
      mode: paintModeFor(result),
      days: row.days,
      kinds: row.days.map((day) => cellAction(day, row.habit.rule.check)),
      start: col,
      last: col,
      pending: event.pointerType !== 'mouse',
      touched: new Map(),
      timers: [],
    }
    stroke.current = next
    if (!next.pending) paintAt(next, col)
    window.addEventListener('pointermove', onStrokeMove)
    window.addEventListener('pointerup', onStrokeUp)
    window.addEventListener('pointercancel', onStrokeCancel)
  }

  // Never leave a stroke's listeners behind.
  // biome-ignore lint/correctness/useExhaustiveDependencies: unmount only
  useEffect(() => () => endStroke(false), [])

  const style = {
    '--days': days.length,
    gridTemplateColumns: wide ? COLUMNS[span] : undefined,
  } as CSSProperties

  return (
    <section
      aria-labelledby="habits-matrix"
      className="hm-glass relative isolate flex min-w-0 flex-col gap-5 overflow-hidden rounded-[32px] p-4 sm:p-6"
    >
      <span
        aria-hidden
        className="hm-pool pointer-events-none absolute -top-24 -left-16 -z-10 size-80 rounded-full bg-[var(--hm-peach)]/12"
      />
      <span
        aria-hidden
        className="hm-pool pointer-events-none absolute -right-20 -bottom-28 -z-10 size-96 rounded-full bg-[#6c7a96]/20 [animation-delay:-12s]"
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col items-start gap-2">
          <h2
            id="habits-matrix"
            className="text-2xl font-semibold tracking-tight whitespace-nowrap text-ink sm:text-[1.75rem]"
          >
            {month ? 'Monthly calendar' : 'Weekly calendar'}
          </h2>
          <span className="hm-glass rounded-full px-3 py-1 text-xs font-medium text-muted tabular-nums">
            {month
              ? parseIsoDate(start).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
              : dateRangeLabel(start, end)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SpanSwitch span={span} onSpan={onSpan} />
          <nav aria-label={word.label} className="flex items-center gap-1.5">
            <CapsuleButton label={`Previous ${span}`} onClick={() => onStep(steps.previous)}>
              <ChevronLeft className="size-4" aria-hidden />
            </CapsuleButton>
            <CapsuleButton
              disabled={steps.current}
              onClick={() => onStep(null)}
              className="px-4 text-sm font-medium"
            >
              {word.this}
            </CapsuleButton>
            <CapsuleButton
              label={`Next ${span}`}
              disabled={steps.next === undefined}
              onClick={() => steps.next !== undefined && onStep(steps.next)}
            >
              <ChevronRight className="size-4" aria-hidden />
            </CapsuleButton>
          </nav>
        </div>
      </div>

      <div className="relative">
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={`${span}:${start}`}
            ref={gridRef}
            custom={direction}
            variants={reduce ? GLIDE_REDUCED : GLIDE}
            initial="enter"
            animate="center"
            exit="exit"
            transition={reduce ? FADE : SPRING_SOFT}
            className="relative flex flex-col gap-2.5 sm:grid sm:gap-x-0 sm:gap-y-2.5"
            style={style}
            // The column over today catches the light where the pointer is (`--sy`).
            onPointerMove={sheen}
            onFocus={(event) => {
              const { row, col } = (event.target as HTMLElement).dataset
              if (row !== undefined && col !== undefined)
                setCursor({ row: Number(row), col: Number(col) })
            }}
          >
            {wide && (
              <div
                aria-hidden
                className="grid grid-cols-subgrid items-end px-4 pb-1"
                style={{ gridColumn: '1 / -1', gridRow: 1 }}
              >
                <span className="pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Habit
                </span>
                {days.map((day) => (
                  <DayHeader key={day} day={day} today={day === today} month={month} />
                ))}
                <span className="pb-1 text-center text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Target
                </span>
              </div>
            )}

            {wide &&
              todayIndex >= 0 &&
              spans.map(([from, to]) => (
                <div
                  key={from}
                  aria-hidden
                  className="hm-spotlight pointer-events-none relative z-[2] -mt-1 -mb-1"
                  style={{
                    gridColumn: todayIndex + 2,
                    gridRow: `${from} / ${to + 1}`,
                    marginInline: month ? '-1px' : '2px',
                  }}
                />
              ))}

            {rows.map((row, rowIndex) => {
              const isOpen = row.habit.slug === open
              return (
                <MatrixRowGroup
                  key={row.habit.slug}
                  row={row}
                  rowIndex={rowIndex}
                  gridRow={placed[rowIndex]}
                  span={span}
                  today={today}
                  wide={wide}
                  freezes={freezes}
                  search={search}
                  open={isOpen}
                  dimmed={open !== null && !isOpen && wide}
                  cursor={cursor}
                  handlers={handlers}
                  isBusy={(day) => isBusy(row.habit.slug, day)}
                  onToggle={(result) => onToggle(row.habit.slug, result)}
                  onAction={(day, action) => onAction(row.habit.slug, day, action)}
                  onPaintStart={(col, event) => startStroke(rowIndex, row, col, event)}
                  onCellKey={onCellKey}
                  onOpen={() => onOpen(isOpen ? null : row.habit.slug)}
                  drawer={
                    wide && isOpen ? (
                      <HabitDetailPane
                        row={row}
                        span={span}
                        asOf={today}
                        onClose={() => onOpen(null)}
                        onEdit={() => onEdit(row.habit.slug)}
                        onArchive={() => onArchive(row.habit.slug)}
                        onChanged={onChanged}
                      />
                    ) : null
                  }
                />
              )
            })}
          </motion.div>
        </AnimatePresence>
      </div>

      <ul
        aria-label="Legend"
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted"
      >
        {(
          [
            ['done', 'Done'],
            ['open', 'To do'],
            ['missed', 'Missed'],
            ['scheduled', 'Coming up'],
            ['frozen', 'Frozen'],
          ] as const
        ).map(([look, label]) => (
          <li key={look} className="flex items-center gap-1.5">
            <span aria-hidden data-look={look} className="hm-node h-2.5 w-5 rounded-full" />
            {label}
          </li>
        ))}
      </ul>

      {!wide && (
        <BottomSheet
          open={openRow !== null}
          title={openRow?.habit.name ?? 'Habit'}
          onClose={() => onOpen(null)}
        >
          {openRow !== null && (
            <HabitDetailPane
              row={openRow}
              span={span}
              asOf={today}
              onClose={() => onOpen(null)}
              onEdit={() => onEdit(openRow.habit.slug)}
              onArchive={() => onArchive(openRow.habit.slug)}
              onChanged={onChanged}
            />
          )}
        </BottomSheet>
      )}
    </section>
  )
}

/** Which way the matrix glides: forward (+1) to a later period or from Week to Month. */
function useGlideDirection(span: HabitSpan, start: string): number {
  const before = useRef({ span, start })
  const [direction, setDirection] = useState(1)
  useEffect(() => {
    const was = before.current
    if (was.span !== span) setDirection(span === 'month' ? 1 : -1)
    else if (was.start !== start) setDirection(start > was.start ? 1 : -1)
    before.current = { span, start }
  }, [span, start])
  return direction
}

/** Week · Month: a glass capsule with a peach lens that springs to the chosen option. */
function SpanSwitch({ span, onSpan }: { span: HabitSpan; onSpan: (span: HabitSpan) => void }) {
  const reduce = useReducedMotion()
  return (
    <fieldset className="hm-glass relative grid h-10 grid-cols-2 rounded-full p-1">
      <legend className="sr-only">Show</legend>
      {(['week', 'month'] as const).map((option) => (
        <label
          key={option}
          className={cn(
            'relative flex cursor-pointer items-center justify-center rounded-full px-4 text-sm font-medium motion-safe:transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--hm-peach)]',
            span === option ? 'text-[var(--hm-peach)]' : 'text-muted hover:text-ink',
          )}
        >
          {span === option && (
            <motion.span
              layoutId="habits-span-lens"
              aria-hidden
              className="absolute inset-0 -z-10 rounded-full bg-[var(--hm-peach)]/15 shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_0_14px_-4px_var(--hm-peach)] ring-1 ring-[var(--hm-peach)]/35 ring-inset"
              transition={reduce ? FADE : SPRING_PILL}
            />
          )}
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

function CapsuleButton({
  label,
  disabled = false,
  onClick,
  className,
  children,
}: {
  label?: string
  disabled?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  const reduce = useReducedMotion()
  return (
    <motion.button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      whileTap={reduce || disabled ? undefined : { scale: 0.92 }}
      className={cn(
        'hm-glass grid h-10 min-w-10 place-items-center rounded-[14px] text-ink/85 motion-safe:transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none disabled:text-muted disabled:opacity-70',
        className,
      )}
    >
      {children}
    </motion.button>
  )
}

function DayHeader({ day, today, month }: { day: string; today: boolean; month: boolean }) {
  const date = parseIsoDate(day)
  return (
    <span
      className={cn(
        'relative z-[3] flex flex-col items-center pb-1 leading-tight',
        today ? 'text-[var(--hm-peach)]' : 'text-muted',
      )}
    >
      <span className={month ? 'text-[9px]' : 'text-[13px]'}>
        {date.toLocaleDateString('en-GB', { weekday: month ? 'narrow' : 'short' })}
      </span>
      <span
        className={cn(
          'font-semibold tabular-nums',
          month ? 'text-[11px]' : 'text-base',
          !today && 'text-ink',
        )}
      >
        {date.getDate()}
      </span>
    </span>
  )
}

/** One habit's row, and its drawer under it when open. */
function MatrixRowGroup({
  row,
  rowIndex,
  gridRow,
  span,
  today,
  wide,
  freezes,
  search,
  open,
  dimmed,
  cursor,
  handlers,
  isBusy,
  onToggle,
  onAction,
  onPaintStart,
  onCellKey,
  onOpen,
  drawer,
}: {
  row: HabitSpanRow
  rowIndex: number
  gridRow: number
  span: HabitSpan
  today: string
  wide: boolean
  freezes: HabitFreeze[]
  search: string
  open: boolean
  dimmed: boolean
  cursor: { row: number; col: number }
  handlers: HabitMenuHandlers
  isBusy: (day: string) => boolean
  onToggle: (result: HabitDayResult) => void
  onAction: (day: string, action: RowAction) => void
  onPaintStart: (col: number, event: PointerEvent<HTMLButtonElement>) => void
  onCellKey: (event: KeyboardEvent<HTMLElement>) => void
  onOpen: () => void
  drawer: ReactNode
}) {
  const { habit, days, target, streak } = row
  const reduce = useReducedMotion()
  const month = span === 'month'
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  const sheen = useSheen<HTMLDivElement>()
  const [shimmer, setShimmer] = useState(0)
  const streakText = streak.count > 0 ? shortStreak(streak) : null

  return (
    <>
      <motion.div
        data-open={open}
        className={cn(
          'group/row hm-glass hm-sheen relative flex flex-wrap items-center gap-x-2 gap-y-2.5 overflow-hidden rounded-[22px] px-3 py-3 sm:grid sm:grid-cols-subgrid sm:gap-y-0 sm:px-4 sm:py-2.5',
          month && 'sm:py-2',
          habit.flag && FLAG_LOOK[habit.flag].wash,
        )}
        style={wide ? { gridColumn: '1 / -1', gridRow } : undefined}
        animate={{ opacity: dimmed ? 0.65 : 1 }}
        transition={reduce ? FADE : { duration: 0.3 }}
        onPointerMove={sheen}
        onClick={(event) => {
          // A click on the row's blank space opens its detail; days and menus handle their own.
          if ((event.target as HTMLElement).closest('button, a, [role="menu"]') === null) onOpen()
        }}
      >
        <AnimatePresence>
          {shimmer > 0 && (
            <span
              key={shimmer}
              aria-hidden
              className="hm-shimmer pointer-events-none absolute inset-0 rounded-[inherit]"
              onAnimationEnd={() => setShimmer(0)}
            />
          )}
        </AnimatePresence>

        <div
          className="flex min-w-0 flex-1 items-center gap-2 sm:col-start-1 sm:row-start-1 sm:pr-3"
          style={wide ? { gridColumn: 1, gridRow: 1 } : undefined}
        >
          <HabitMenu
            row={row}
            day={today}
            freezes={freezes}
            selected={open}
            search={search}
            handlers={handlers}
          >
            <button
              type="button"
              aria-expanded={open}
              data-row={rowIndex}
              data-col={-1}
              tabIndex={cursor.row === rowIndex && cursor.col === -1 ? 0 : -1}
              onKeyDown={onCellKey}
              onClick={onOpen}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1 text-left select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn(
                  'relative grid shrink-0 place-items-center rounded-[10px] bg-[var(--hm-well-hover)] text-ink/80',
                  month ? 'size-7' : 'size-8',
                )}
              >
                <Icon className={month ? 'size-3.5' : 'size-4'} />
                <FlagBadge flag={habit.flag} />
              </span>
              <span
                className={cn(
                  'min-w-0 truncate font-medium text-ink',
                  month ? 'text-sm' : 'text-[15px]',
                )}
              >
                {habit.name}
              </span>
            </button>
          </HabitMenu>
          <span
            className={cn(
              'hm-streak inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
              streakText === null && 'invisible',
              month && 'sm:hidden',
            )}
            title={streakText === null ? undefined : `Streak: ${streakText}`}
          >
            <Flame className="size-3" aria-hidden />
            {streakText ?? '0d'}
          </span>
        </div>

        <div
          className="order-last sm:order-none sm:contents"
          style={wide ? undefined : { width: '100%' }}
        >
          {/* The recessed track behind the days (wide screens); on a phone the track is this
              wrapper itself. */}
          {wide && (
            <span
              aria-hidden
              className="hm-track pointer-events-none mx-0.5 rounded-full"
              style={{
                gridColumn: `2 / span ${days.length}`,
                gridRow: 1,
                height: month ? '1.75rem' : '2.75rem',
                alignSelf: 'center',
              }}
            />
          )}
          <div
            className={cn(
              'hm-track flex items-center rounded-full p-1 sm:contents',
              month && 'overflow-x-auto',
            )}
          >
            {days.map((result, col) => {
              const next = days[col + 1]
              const linked = result.status === 'done' && next?.status === 'done'
              const reason = reasonLine({ habit, result })
              const label = `${habit.name}, ${shortDay(result.day)}: ${DAY_STATUS_LABEL[result.status]}${
                reason === null ? '' : `, ${reason}`
              }`
              return (
                <div
                  key={result.day}
                  className={cn(
                    'relative z-[3] flex-1 touch-pan-y',
                    month ? 'min-w-5 px-[1.5px] sm:min-w-0' : 'px-1 sm:px-[5px]',
                    !wide &&
                      result.day === today &&
                      'rounded-full ring-1 ring-[var(--hm-peach)]/60',
                  )}
                  style={wide ? { gridColumn: col + 2, gridRow: 1 } : undefined}
                >
                  {linked && !month && (
                    <span
                      aria-hidden
                      className="hm-link pointer-events-none absolute top-1/2 left-1/2 h-1.5 w-full -translate-y-1/2 rounded-full"
                    />
                  )}
                  <DayNode
                    result={result}
                    label={label}
                    kind={cellAction(result, habit.rule.check)}
                    actions={rowActions(
                      result,
                      ownDayFreeze(freezes, habit.slug, result.day) !== undefined,
                    )}
                    busy={isBusy(result.day)}
                    compact={month}
                    tabbable={cursor.row === rowIndex && cursor.col === col}
                    position={{ row: rowIndex, col }}
                    onPaintStart={(event) => onPaintStart(col, event)}
                    onToggle={() => onToggle(result)}
                    onAction={(action) => onAction(result.day, action)}
                    onKeyDown={onCellKey}
                  />
                </div>
              )
            })}
          </div>
        </div>

        <div
          className="flex justify-center"
          style={wide ? { gridColumn: days.length + 2, gridRow: 1 } : undefined}
        >
          <TargetRing
            target={target}
            span={span}
            size={!wide ? 40 : month ? 42 : 54}
            onReached={() => !reduce && setShimmer((count) => count + 1)}
          />
        </div>
      </motion.div>

      <AnimatePresence initial={false}>
        {drawer !== null && (
          <motion.div
            key="drawer"
            className="relative z-[4] overflow-hidden"
            style={{ gridColumn: '1 / -1', gridRow: gridRow + 1 }}
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduce ? FADE : SPRING_SOFT}
          >
            <div className="hm-glass mx-2 rounded-[18px]">{drawer}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
