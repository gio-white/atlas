import { type LucideIcon, Moon, Repeat, Sun, Sunrise } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { Habit, HabitSpanRow, TimeOfDay } from '@/lib/api'
import { frequencyLabel, streakLabel } from '@/lib/habits'
import { cn } from '@/lib/utils'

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
 * picking it again shows every habit. New habit sits at the bottom, archived habits under it.
 */
export function HabitListPanel({
  rows,
  archived,
  selected,
  search,
  compact = false,
  onSelect,
}: {
  rows: HabitSpanRow[]
  archived: Habit[]
  selected: string | null
  search: string
  /** The Month view's narrower panel: names only, so the calendar gets the room. */
  compact?: boolean
  onSelect: (slug: string | null) => void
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
            onClick={() => onSelect(null)}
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
            <HabitButton
              row={row}
              compact={compact}
              active={selected === row.habit.slug}
              onClick={() => onSelect(selected === row.habit.slug ? null : row.habit.slug)}
            />
          </li>
        ))}
      </ul>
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
}: {
  row: HabitSpanRow
  compact: boolean
  active: boolean
  onClick: () => void
}) {
  const { habit, streak } = row
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  const streakText = streakLabel(streak)
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-11 w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left motion-safe:transition-[background-color,border-color,box-shadow] motion-safe:duration-500 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
        active
          ? 'border-accent/70 bg-accent/12 shadow-[0_0_0_1px_var(--accent),0_8px_24px_-12px_var(--accent-strong)]'
          : 'border-transparent bg-[var(--glass-inset)] hover:border-line hover:bg-[var(--glass-fill-hover)]',
      )}
    >
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-xl',
          active ? 'bg-accent-strong/25 text-accent' : 'bg-[var(--glass-fill-hover)] text-muted',
        )}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold whitespace-nowrap text-ink">
          {habit.name}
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
