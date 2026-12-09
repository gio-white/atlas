import { type LucideIcon, Moon, Repeat, Sun, Sunrise } from 'lucide-react'
import { type ComponentProps, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { Habit, HabitFreeze, HabitSpanRow, TimeOfDay } from '@/lib/api'
import { FLAG_LOOK, flagWords } from '@/lib/habitFlags'
import { frequencyLabel, streakLabel } from '@/lib/habits'
import { cn } from '@/lib/utils'

import { HabitMenu, type HabitMenuHandlers } from './HabitMenu'
import { NewHabitButton } from './NewHabitButton'
import { Streak } from './Streak'

/** A habit's badge: its time of day, so the list reads as the shape of a day. */
export const TIME_OF_DAY_ICON: Record<TimeOfDay, LucideIcon> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Moon,
  anytime: Repeat,
}

/**
 * The Habits page's list of tracked habits, a glass panel on the left (a row of chips above the
 * calendar on narrow screens). Picking a habit narrows the calendar and the stats to it;
 * picking it again shows every habit. Right-click a habit (long press on a phone) for its menu:
 * flag it, answer the day, archive it. A flagged habit wears its flag's colour on the left edge
 * and a badge on its icon. New habit sits at the bottom, archived habits under it.
 */
export function HabitListPanel({
  rows,
  archived,
  selected,
  search,
  day,
  freezes,
  handlers,
  compact = false,
}: {
  rows: HabitSpanRow[]
  archived: Habit[]
  selected: string | null
  search: string
  /** The day the page is looking at, for the menu's day actions. */
  day: string
  freezes: HabitFreeze[]
  handlers: HabitMenuHandlers
  /** The Month view's narrower panel: names only, so the calendar gets the room. */
  compact?: boolean
}) {
  const listRef = useRef<HTMLUListElement>(null)
  // On a phone the list is a row of chips; keep the picked one in view.
  useEffect(() => {
    if (selected === null) return
    listRef.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected])
  return (
    <Glass
      as="aside"
      variant="panel"
      radius={20}
      aria-label="Your habits"
      className="relative flex min-w-0 flex-col gap-3 rounded-[20px] p-3 lg:sticky lg:top-20 lg:min-h-[calc(100svh-7rem)] lg:p-4"
    >
      <div className="flex min-h-7 items-center justify-between gap-2 px-1">
        <h2 className="text-sm font-semibold text-ink">
          Tracking <span className="text-muted tabular-nums">{rows.length}</span>
        </h2>
        {selected !== null && (
          <button
            type="button"
            onClick={() => handlers.onSelect(null)}
            className="rounded-full px-2 py-1 text-xs font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            Show all
          </button>
        )}
      </div>
      <ul
        ref={listRef}
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0"
      >
        {rows.map((row) => (
          <li key={row.habit.slug} className="shrink-0 lg:shrink">
            <HabitMenu
              row={row}
              day={day}
              freezes={freezes}
              selected={selected === row.habit.slug}
              search={search}
              handlers={handlers}
            >
              <HabitButton
                row={row}
                compact={compact}
                active={selected === row.habit.slug}
                onClick={() =>
                  handlers.onSelect(selected === row.habit.slug ? null : row.habit.slug)
                }
              />
            </HabitMenu>
          </li>
        ))}
      </ul>
      {rows.length > 0 && (
        <p className="hidden px-1 text-xs text-muted lg:block">Right-click a habit to flag it.</p>
      )}
      <div className="mt-auto hidden flex-col gap-3 lg:flex">
        {archived.length > 0 && (
          <section aria-label="Archived" className="flex flex-col gap-1 border-t border-line pt-3">
            <h3 className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">
              Archived
            </h3>
            <ul className="flex flex-col">
              {archived.map((habit) => (
                <li key={habit.slug}>
                  <Link
                    to={{ pathname: `/habit/${habit.slug}`, search }}
                    className="flex min-h-9 items-center rounded-lg px-2 text-sm text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                  >
                    {habit.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="[&>button]:w-full">
          <NewHabitButton />
        </div>
      </div>
    </Glass>
  )
}

function HabitButton({
  row,
  compact,
  active,
  onClick,
  ...trigger
}: {
  row: HabitSpanRow
  compact: boolean
  active: boolean
  onClick: () => void
} & Omit<ComponentProps<'button'>, 'onClick'>) {
  const { habit, streak } = row
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  const streakText = streakLabel(streak)
  const flag = habit.flag ? FLAG_LOOK[habit.flag] : null
  return (
    <button
      type="button"
      {...trigger}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'relative flex min-h-11 w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left select-none [-webkit-touch-callout:none] motion-safe:transition-[background-color,border-color,box-shadow] motion-safe:duration-500 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none data-[state=open]:bg-[var(--glass-fill-active)]',
        active
          ? 'border-accent/70 bg-accent/12 shadow-[0_0_0_1px_var(--accent),0_8px_24px_-12px_var(--accent-strong)]'
          : cn(
              'border-transparent bg-[var(--glass-inset)] hover:border-line hover:bg-[var(--glass-fill-hover)]',
              flag?.wash,
            ),
      )}
    >
      <span
        className={cn(
          'relative grid size-8 shrink-0 place-items-center rounded-xl',
          active ? 'bg-accent-strong/25 text-accent' : 'bg-[var(--glass-fill-hover)] text-muted',
        )}
        aria-hidden
      >
        <Icon className="size-4" />
        <FlagBadge flag={habit.flag} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold whitespace-nowrap text-ink">
          {habit.name}
          {habit.flag && <span className="sr-only">{flagWords(habit.flag)}</span>}
        </span>
        <span
          className={cn(
            'hidden items-center gap-1.5 text-xs text-muted',
            compact ? 'lg:hidden' : 'lg:flex',
          )}
        >
          <span className="truncate">{frequencyLabel(habit.rule)}</span>
          {streakText !== null && (
            <>
              <span aria-hidden>·</span>
              <Streak label={streakText} />
            </>
          )}
        </span>
      </span>
    </button>
  )
}

/** The flag's small badge on a habit's icon, fading in and out when the flag changes. */
export function FlagBadge({ flag }: { flag: Habit['flag'] }) {
  const look = flag ? FLAG_LOOK[flag] : null
  const FlagIcon = look?.icon
  return (
    <span
      className={cn(
        'absolute -top-1 -right-1 grid size-4 place-items-center rounded-full ring-2 ring-[var(--glass-solid)] motion-safe:transition-[opacity,transform] motion-safe:duration-500',
        look ? cn(look.badge, 'scale-100 opacity-100') : 'scale-50 opacity-0',
      )}
    >
      {FlagIcon && <FlagIcon className="size-2.5" strokeWidth={2.5} />}
    </span>
  )
}
