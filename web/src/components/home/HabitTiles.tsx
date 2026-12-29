import { ArrowRight, Check, Flame, Snowflake } from 'lucide-react'
import { type ReactElement, useState } from 'react'
import { Link } from 'react-router-dom'

import { DayContextMenu, DayMenu } from '@/components/habits/DayMenu'
import { HabitDetailDialog } from '@/components/habits/matrix/HabitDetailDialog'
import type { useDayActions } from '@/components/habits/useDayActions'
import type { HabitFreeze, HabitSpanRow, HabitsSpanView, HabitTarget } from '@/lib/api'
import { shortDay } from '@/lib/dates'
import { habitIcon } from '@/lib/habitIcon'
import { ringPieces, ringShare } from '@/lib/habitMatrix'
import {
  cellAction,
  DAY_STATUS_LABEL,
  ownDayFreeze,
  reasonLine,
  rowActions,
  streakFigure,
} from '@/lib/habits'
import { HOME_HABITS, type HomeTiles, toggleHomeHabit } from '@/lib/homeHabits'
import { cn } from '@/lib/utils'

/** A streak shows once it is worth keeping: this many days, weeks or months. */
const STREAK_SHOWN = 2

const SIZE = 80
const MIDDLE = SIZE / 2
const TARGET_RADIUS = 30
const EXTRA_RADIUS = 37
/** The gap between two pieces, in degrees. */
const GAP = 14

/** The piece `index` of `count` round a circle, as an arc path; one piece is the whole circle. */
function piece(radius: number, index: number, count: number): string {
  const gap = count > 1 ? GAP : 0.01
  const angle = (degrees: number) => ((degrees - 90) * Math.PI) / 180
  const from = angle((index * 360) / count + gap / 2)
  const to = angle(((index + 1) * 360) / count - gap / 2)
  const at = (a: number) => `${MIDDLE + radius * Math.cos(a)} ${MIDDLE + radius * Math.sin(a)}`
  return `M${at(from)}A${radius} ${radius} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}`
}

/**
 * A habit's week as a ring in pieces, one per day its target asks for, filled as you do them. Days
 * past the target add pieces to a second, thin, lighter ring outside it.
 */
function WeekRing({ target }: { target: HabitTarget | null }) {
  const pieces = ringPieces(target)
  const extra = target === null || pieces === null ? 0 : Math.min(target.extra, pieces.length)
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="none"
      strokeLinecap="round"
      aria-hidden="true"
      className="absolute inset-0"
    >
      {pieces === null ? (
        <>
          <circle
            className="hm-ring-piece"
            cx={MIDDLE}
            cy={MIDDLE}
            r={TARGET_RADIUS}
            strokeWidth="5"
          />
          <circle
            className="hm-ring-fill"
            cx={MIDDLE}
            cy={MIDDLE}
            r={TARGET_RADIUS}
            strokeWidth="5"
            pathLength="100"
            strokeDasharray={`${ringShare(target) * 100} 100`}
            transform={`rotate(-90 ${MIDDLE} ${MIDDLE})`}
            opacity={ringShare(target) > 0 ? 1 : 0}
          />
        </>
      ) : (
        pieces.map((filled, index) => (
          <path
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces are positions
            key={index}
            d={piece(TARGET_RADIUS, index, pieces.length)}
            strokeWidth="5"
            className={cn('hm-ring-piece', filled && 'hm-ring-fill')}
          />
        ))
      )}
      {Array.from({ length: extra }, (_, index) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces are positions
          key={index}
          d={piece(EXTRA_RADIUS, index, pieces?.length ?? 1)}
          strokeWidth="2.5"
          className="habit-extra"
        />
      ))}
    </svg>
  )
}

/** "3 of 5 this week, 1 more than planned", for the tile's button. */
function weekWords(target: HabitTarget | null): string {
  if (target === null) return 'nothing due this week'
  const base = `${target.done} of ${target.target} this week`
  return target.extra > 0 ? `${base}, ${target.extra} more than planned` : base
}

function Tile({
  row,
  day,
  freezes,
  actions,
  onOpen,
}: {
  row: HabitSpanRow
  day: string
  freezes: HabitFreeze[]
  actions: ReturnType<typeof useDayActions>
  onOpen: () => void
}) {
  const { habit, target, streak } = row
  const original = row.days.find((result) => result.day === day)
  const result = original === undefined ? null : actions.shown(habit.slug, original)
  const done = result?.status === 'done'
  const busy = actions.isBusy(habit.slug, day)
  const kind = result === null ? 'none' : cellAction(result, habit.rule.check)
  const menu =
    result === null ? [] : rowActions(result, ownDayFreeze(freezes, habit.slug, day) !== undefined)
  const act = (action: (typeof menu)[number]) => actions.act(habit.slug, day, action, freezes)
  const Icon = done ? Check : result?.status === 'frozen' ? Snowflake : habitIcon(habit)
  const reason = result === null ? null : reasonLine({ habit, result })
  const state = result === null ? 'Not scheduled' : DAY_STATUS_LABEL[result.status]

  const button = (
    <button
      type="button"
      disabled={busy}
      aria-pressed={kind === 'toggle' ? done : undefined}
      aria-label={`${habit.name}, ${shortDay(day)}: ${state}${reason === null ? '' : `, ${reason}`}, ${weekWords(target)}`}
      // Nothing to tick today: the ring opens the habit, like its name.
      onClick={
        kind === 'toggle' && result !== null
          ? () => actions.toggle(habit.slug, result, day, habit.rule.frequency)
          : kind === 'none'
            ? onOpen
            : undefined
      }
      className={cn(
        'press relative grid size-20 place-items-center rounded-full max-md:size-16 max-[23.5rem]:size-14 focus-visible:outline-none disabled:opacity-60',
        done ? 'text-done' : 'text-[var(--glass-ink-dim)] hover:text-ink',
      )}
    >
      <WeekRing target={target} />
      <Icon className="size-6" strokeWidth={done ? 2.75 : 2} aria-hidden />
    </button>
  )
  const withMenu: ReactElement =
    kind === 'menu' ? (
      <DayMenu actions={menu} onAction={act} disabled={busy}>
        {button}
      </DayMenu>
    ) : (
      button
    )

  return (
    <li
      className="habit-tile flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-tile px-1 py-2 md:px-2 md:py-3"
      data-done={done}
    >
      {kind === 'none' ? (
        withMenu
      ) : (
        <DayContextMenu actions={menu} onAction={act} disabled={busy}>
          <span className="block">{withMenu}</span>
        </DayContextMenu>
      )}
      <button
        type="button"
        onClick={onOpen}
        title={habit.name}
        className="max-w-full truncate rounded-lg px-1 text-xs touch:-my-1.5 touch:py-1.5 font-medium text-ink hover:text-accent md:text-sm focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        {habit.name}
      </button>
      <p className="flex h-4 items-center gap-1.5 text-2xs text-muted tabular-nums md:gap-2.5 md:text-xs">
        <span aria-hidden>
          {target === null ? 'Nothing due' : `${target.done} of ${target.target}`}
          {target !== null && target.extra > 0 && (
            <span className="ml-1 font-medium text-accent">+{target.extra}</span>
          )}
        </span>
        {streak.count >= STREAK_SHOWN && (
          <span
            className="inline-flex items-center gap-0.5 text-accent"
            title={`Streak: ${streakFigure(streak.count, streak.period)}`}
          >
            <Flame className="size-3.5" aria-hidden />
            <span aria-hidden>
              {streak.count}
              {streak.period[0]}
            </span>
            <span className="sr-only">Streak: {streakFigure(streak.count, streak.period)}</span>
          </span>
        )}
      </p>
    </li>
  )
}

/**
 * Home's habits as square tiles, three by two or four by two (`homeTiles`): a ring for the week against the habit's own target with the
 * habit's icon inside. Press the ring to tick today (a data habit's opens its day menu), press the name
 * for the habit's detail (a window, or a bottom sheet on a phone). When there are more habits than
 * places, the last tile says how many and opens the Habits page.
 */
export function HabitTiles({
  week,
  tiles,
  day,
  freezes,
  actions,
  search,
  onChanged,
}: {
  week: HabitsSpanView
  /** The habits to show, of the week's, and how many more there are. */
  tiles: HomeTiles
  day: string
  freezes: HabitFreeze[]
  actions: ReturnType<typeof useDayActions>
  search: string
  onChanged: () => Promise<void>
}) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <ul
        aria-label="Habits on Home"
        className={cn(
          'grid flex-1 auto-rows-fr grid-cols-3 gap-2.5',
          tiles.columns === 4 && 'xl:grid-cols-4',
        )}
      >
        {tiles.rows.map((row) => (
          <Tile
            key={row.habit.slug}
            row={row}
            day={day}
            freezes={freezes}
            actions={actions}
            onOpen={() => setOpen(row.habit.slug)}
          />
        ))}
        {tiles.more > 0 && (
          <li>
            <Link
              to={{ pathname: '/habits', search }}
              aria-label={`All habits, ${tiles.more} more`}
              className="habit-tile grid h-full min-h-28 place-content-center justify-items-center gap-1.5 rounded-tile text-muted hover:bg-[var(--quiet-fill)] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <span className="font-display text-[1.625rem] leading-none font-semibold text-ink tabular-nums">
                +{tiles.more}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium md:text-sm">
                All habits
                <ArrowRight className="size-3.5" aria-hidden />
              </span>
            </Link>
          </li>
        )}
      </ul>
      <HabitDetailDialog
        row={week.rows.find((row) => row.habit.slug === open) ?? null}
        span="week"
        asOf={week.as_of}
        onClose={() => setOpen(null)}
        onChanged={onChanged}
      />
    </>
  )
}

/** Choosing the habits on Home: every active habit, the ones shown ticked, up to eight. */
export function HabitChooser({
  rows,
  shown,
  onChange,
}: {
  rows: HabitSpanRow[]
  shown: string[]
  onChange: (slugs: string[]) => void
}) {
  const full = shown.length >= HOME_HABITS
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted" role="status">
        {shown.length} of {HOME_HABITS} on Home{full && '. Take one off to add another'}
      </p>
      <ul aria-label="Choose habits" className="grid grid-cols-1 gap-1.5 @min-[26rem]:grid-cols-2">
        {rows.map(({ habit }) => {
          const on = shown.includes(habit.slug)
          const Icon = habitIcon(habit)
          return (
            <li key={habit.slug}>
              <button
                type="button"
                aria-pressed={on}
                disabled={full && !on}
                onClick={() => onChange(toggleHomeHabit(shown, habit.slug))}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3.5 text-left text-sm text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-45',
                  on
                    ? 'bg-accent-strong/20'
                    : 'bg-[var(--quiet-fill)] enabled:hover:bg-[var(--quiet-fill-hover)]',
                )}
              >
                <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{habit.name}</span>
                <Check
                  className={cn('size-4 shrink-0 text-done', !on && 'invisible')}
                  strokeWidth={2.75}
                  aria-hidden
                />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
