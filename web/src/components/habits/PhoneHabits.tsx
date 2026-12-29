import { Check, ChevronLeft, ChevronRight, Flame, Snowflake } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { type ReactElement, type ReactNode, useRef, useState } from 'react'
import { Leaving } from '@/components/ui/leaving'

import '@/components/habits/phoneHabits.css'
import { Segmented } from '@/components/glass/Segmented'
import { PhoneCard, PhoneSheet } from '@/components/phone/PhoneCard'
import { Button } from '@/components/ui/button'
import type {
  HabitDayResult,
  HabitFreeze,
  HabitSpan,
  HabitSpanRow,
  HabitsSpanView,
} from '@/lib/api'
import { formatDate, longDateLabel, parseIsoDate } from '@/lib/dates'
import { FLAG_LOOK } from '@/lib/habitFlags'
import {
  cellAction,
  DAY_STATUS_LABEL,
  dayCountLabel,
  ownDayFreeze,
  reasonLine,
  rowActions,
  streakFigure,
} from '@/lib/habits'
import { weekSpanLabel } from '@/lib/homeWeeks'
import { todayIso } from '@/lib/utils'

import { DayMenu } from './DayMenu'
import { HabitMenu, type HabitMenuHandlers } from './HabitMenu'
import { BottomSheet } from './matrix/BottomSheet'
import { HabitDetailPane } from './matrix/HabitDetailPane'

/** The phone's views: today's ticks, and the week and the month at a glance. */
export type PhoneHabitsView = 'today' | HabitSpan

/** How far a row is pulled to the right to tick it. */
const SWIPE_PX = 90
/** A streak shows once it is worth keeping. */
const STREAK_SHOWN = 2
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Where a day falls in a week that starts on Monday, from 1. */
const weekdayColumn = (day: string) => ((parseIsoDate(day).getDay() + 6) % 7) + 1

/** The row over the habits: the three views, and beside them the day's count or the way to
 * another week or month. */
export function PhoneHabitsBar({
  view,
  onView,
  shown,
  steps,
  onStep,
}: {
  view: PhoneHabitsView
  onView: (view: PhoneHabitsView) => void
  /** Null while it loads: the switch stays where it is. */
  shown: HabitsSpanView | null
  steps: { previous: string | null; next: string | null | undefined } | null
  /** Shows the week or month of another day, null for today's. */
  onStep: (day: string | null) => void
}) {
  const count = shown?.days.find((one) => one.day === shown.as_of)
  const name =
    shown === null
      ? ''
      : shown.span === 'week'
        ? weekSpanLabel(shown.start)
        : formatDate(parseIsoDate(shown.start), { month: 'short' })
  return (
    <div className="phone-habits-bar">
      <Segmented
        label="View"
        size="lg"
        value={view}
        onChange={onView}
        options={[
          {
            id: 'today',
            label: shown === null || shown.as_of === todayIso() ? 'Today' : 'Day',
          },
          { id: 'week', label: 'Week' },
          { id: 'month', label: 'Month' },
        ]}
      />
      {view === 'today' ? (
        count !== undefined && count.total > 0 && <p>{dayCountLabel(count.done, count.total)}</p>
      ) : (
        <nav aria-label={view === 'week' ? 'Week' : 'Month'}>
          <Step
            label={`Previous ${view}`}
            disabled={steps === null}
            onClick={() => steps !== null && onStep(steps.previous)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Step>
          <span className="phone-habits-range">{name}</span>
          <Step
            label={`Next ${view}`}
            disabled={steps === null || steps.next === undefined}
            onClick={() => steps?.next !== undefined && onStep(steps.next)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Step>
        </nav>
      )}
    </div>
  )
}

function Step({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--quiet-fill)] text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:text-muted disabled:opacity-50"
    >
      {children}
    </button>
  )
}

type Handlers = {
  freezes: HabitFreeze[]
  search: string
  menu: HabitMenuHandlers
  isBusy: (slug: string, day: string) => boolean
  onToggle: (slug: string, result: HabitDayResult) => void
  onOpen: (slug: string | null) => void
}

/**
 * Habits on a phone. **Today** lists the day's habits, each with a large tick; pulling a row to the
 * right ticks it too. **Week** is a dot a day, **Month** a small month a habit: press one to open it
 * large and tick any of its days. A habit's name opens its detail, a long press its menu.
 */
export function PhoneHabits({
  view,
  shown,
  open,
  onEdit,
  onArchive,
  onChanged,
  ...handlers
}: Handlers & {
  view: PhoneHabitsView
  /** The week for Today and Week, the month for Month, with your last ticks on it. */
  shown: HabitsSpanView
  /** The habit whose detail is open. */
  open: string | null
  onEdit: (slug: string) => void
  onArchive: (slug: string) => void
  onChanged: () => Promise<void>
}) {
  const [large, setLarge] = useState<string | null>(null)
  const { rows, as_of: day, span } = shown
  const { onOpen } = handlers
  const opened = rows.find((row) => row.habit.slug === open) ?? null
  const largeRow = view === 'month' ? rows.find((row) => row.habit.slug === large) : undefined
  return (
    <>
      {view === 'today' && <Today rows={rows} day={day} {...handlers} />}
      {view === 'week' && <Week rows={rows} day={day} {...handlers} />}
      {view === 'month' && (
        <ul className="phone-months">
          {rows.map((row) => (
            <SmallMonth
              key={row.habit.slug}
              row={row}
              day={day}
              {...handlers}
              onLarge={() => setLarge(row.habit.slug)}
            />
          ))}
        </ul>
      )}
      <Leaving>
        {largeRow !== undefined && (
          <LargeMonth
            row={largeRow}
            day={day}
            isBusy={handlers.isBusy}
            onToggle={handlers.onToggle}
            onClose={() => setLarge(null)}
            onDetail={() => {
              setLarge(null)
              onOpen(largeRow.habit.slug)
            }}
          />
        )}
      </Leaving>
      <BottomSheet
        open={opened !== null}
        title={opened?.habit.name ?? 'Habit'}
        onClose={() => onOpen(null)}
      >
        {opened !== null && (
          <HabitDetailPane
            row={opened}
            span={span}
            asOf={day}
            onClose={() => onOpen(null)}
            onEdit={() => onEdit(opened.habit.slug)}
            onArchive={() => onArchive(opened.habit.slug)}
            onChanged={onChanged}
          />
        )}
      </BottomSheet>
    </>
  )
}

type ListProps = Handlers & { rows: HabitSpanRow[]; day: string }

/** "3 of 5": how far the habit is with its week or month. */
function targetWords({ target }: HabitSpanRow): string {
  return target === null ? 'Nothing due' : `${target.done + target.extra} of ${target.target}`
}

function FlagMark({ row }: { row: HabitSpanRow }) {
  const flag = row.habit.flag ?? null
  if (flag === null) return null
  const { icon: Icon, label, text } = FLAG_LOOK[flag]
  return (
    <>
      <Icon className={text} aria-hidden />
      <span className="sr-only">{label}</span>
    </>
  )
}

/** A habit's name and a line under it, as the button that opens it, with its menu on a long press. */
function Name({
  row,
  day,
  freezes,
  search,
  menu,
  onPress,
  children,
}: Pick<Handlers, 'freezes' | 'search' | 'menu'> & {
  row: HabitSpanRow
  day: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    <HabitMenu
      row={row}
      day={day}
      freezes={freezes}
      selected={false}
      search={search}
      handlers={menu}
    >
      <button type="button" className="phone-habit-name" onClick={onPress}>
        <span>
          {row.habit.name}
          <FlagMark row={row} />
        </span>
        <small>{children}</small>
      </button>
    </HabitMenu>
  )
}

function Today({ rows, day, ...handlers }: ListProps) {
  const due = rows.flatMap((row) => {
    const result = row.days.find((one) => one.day === day)
    return result === undefined || result.status === 'not_scheduled' ? [] : [{ row, result }]
  })
  if (due.length === 0)
    return (
      <PhoneCard>
        <p className="text-sm text-muted">
          {day === todayIso() ? 'No habits scheduled today.' : 'No habits scheduled on this day.'}
        </p>
      </PhoneCard>
    )
  return (
    <PhoneCard className="phone-list">
      <ul aria-label="Habits" className="phone-rows">
        {due.map(({ row, result }) => (
          <TodayRow key={row.habit.slug} row={row} result={result} {...handlers} />
        ))}
      </ul>
    </PhoneCard>
  )
}

function TodayRow({
  row,
  result,
  freezes,
  search,
  menu,
  isBusy,
  onToggle,
  onOpen,
}: Handlers & { row: HabitSpanRow; result: HabitDayResult }) {
  const reduced = useReducedMotion() === true
  // The press that ends a swipe opens nothing.
  const swiped = useRef(false)
  const { habit, streak } = row
  const done = result.status === 'done'
  const kind = cellAction(result, habit.rule.check)
  const busy = isBusy(habit.slug, result.day)
  const reason = reasonLine({ habit, result })
  const tick = (
    <button
      type="button"
      className="phone-tick"
      data-status={result.status}
      data-yours={kind === 'toggle' || undefined}
      aria-pressed={kind === 'toggle' ? done : undefined}
      disabled={busy || kind === 'none'}
      aria-label={`${habit.name}: ${DAY_STATUS_LABEL[result.status]}${reason === null ? '' : `, ${reason}`}`}
      onClick={kind === 'toggle' ? () => onToggle(habit.slug, result) : undefined}
    >
      {done && <Check aria-hidden />}
      {result.status === 'frozen' && <Snowflake aria-hidden />}
    </button>
  )
  const withMenu: ReactElement =
    kind === 'menu' ? (
      <DayMenu
        actions={rowActions(
          result,
          ownDayFreeze(freezes, habit.slug, result.day) !== undefined,
        ).filter((action) => action !== 'open')}
        onAction={(action) => menu.onDay(habit.slug, result.day, action)}
        disabled={busy}
      >
        {tick}
      </DayMenu>
    ) : (
      tick
    )
  return (
    <li>
      <motion.div
        className="phone-habit"
        drag={kind === 'toggle' && !reduced ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0, right: 0.5 }}
        onDragStart={() => {
          swiped.current = true
        }}
        onDragEnd={(_, info) => {
          setTimeout(() => {
            swiped.current = false
          }, 50)
          if (info.offset.x > SWIPE_PX && !done) onToggle(habit.slug, result)
        }}
      >
        <Name
          row={row}
          day={result.day}
          freezes={freezes}
          search={search}
          menu={menu}
          onPress={() => {
            if (!swiped.current) onOpen(habit.slug)
          }}
        >
          {targetWords(row)}
          {streak.count >= STREAK_SHOWN && (
            <b>
              <Flame aria-hidden />
              <span className="sr-only">Streak: </span>
              {streakFigure(streak.count, streak.period)}
            </b>
          )}
          {habit.rule.check === 'data' && <span>From your data</span>}
        </Name>
        {withMenu}
      </motion.div>
    </li>
  )
}

function Week({ rows, day, freezes, search, menu, onOpen }: ListProps) {
  return (
    <PhoneCard className="phone-list">
      <ul aria-label="Habits" className="phone-rows">
        {rows.map((row) => (
          <li key={row.habit.slug} className="phone-habit">
            <Name
              row={row}
              day={day}
              freezes={freezes}
              search={search}
              menu={menu}
              onPress={() => onOpen(row.habit.slug)}
            >
              {targetWords(row)}
            </Name>
            <Dots row={row} day={day} className="phone-week" />
          </li>
        ))}
      </ul>
    </PhoneCard>
  )
}

/** A dot a day, filled where it was done. */
function Dots({ row, day, className }: { row: HabitSpanRow; day: string; className: string }) {
  const done = row.days.filter((one) => one.status === 'done').length
  return (
    <span
      className={className}
      role="img"
      aria-label={`${done} ${done === 1 ? 'day' : 'days'} done`}
    >
      {row.days.map((one, index) => (
        <i
          key={one.day}
          data-status={one.status}
          data-today={one.day === day || undefined}
          style={
            index === 0 && row.days.length > 7
              ? { gridColumnStart: weekdayColumn(one.day) }
              : undefined
          }
        />
      ))}
    </span>
  )
}

function SmallMonth({
  row,
  day,
  freezes,
  search,
  menu,
  onLarge,
}: Handlers & { row: HabitSpanRow; day: string; onLarge: () => void }) {
  return (
    <li>
      <PhoneCard>
        <Name row={row} day={day} freezes={freezes} search={search} menu={menu} onPress={onLarge}>
          {targetWords(row)}
        </Name>
        <Dots row={row} day={day} className="phone-month" />
      </PhoneCard>
    </li>
  )
}

/** A habit's month with a day to a finger. */
function LargeMonth({
  row,
  day,
  isBusy,
  onToggle,
  onClose,
  onDetail,
}: Pick<Handlers, 'isBusy' | 'onToggle'> & {
  row: HabitSpanRow
  day: string
  onClose: () => void
  onDetail: () => void
}) {
  const { habit } = row
  const yours = habit.rule.check === 'manual'
  return (
    <PhoneSheet
      title={habit.name}
      text={yours ? 'Press a day to tick it.' : 'Filled in from your data.'}
      onClose={onClose}
    >
      {/* Seven days in a row: each keeps to its own place. */}
      <fieldset aria-label="Days" className="phone-month-large [--tap:0px]">
        {WEEKDAYS.map((name) => (
          <span key={name} aria-hidden>
            {name[0]}
          </span>
        ))}
        {row.days.map((result, index) => (
          <button
            key={result.day}
            type="button"
            aria-pressed={result.status === 'done'}
            aria-label={`${longDateLabel(result.day)}: ${DAY_STATUS_LABEL[result.status]}`}
            data-status={result.status}
            data-today={result.day === day || undefined}
            disabled={
              cellAction(result, habit.rule.check) !== 'toggle' || isBusy(habit.slug, result.day)
            }
            style={index === 0 ? { gridColumnStart: weekdayColumn(result.day) } : undefined}
            onClick={() => onToggle(habit.slug, result)}
          >
            {parseIsoDate(result.day).getDate()}
          </button>
        ))}
      </fieldset>
      <Button type="button" variant="secondary" className="h-11" onClick={onDetail}>
        Streak, notes and target
      </Button>
    </PhoneSheet>
  )
}
