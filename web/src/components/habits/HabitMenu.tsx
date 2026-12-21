import { Archive, ArrowUpRight, Filter, FilterX, Snowflake } from 'lucide-react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import type { HabitFlag, HabitFreeze, HabitSpanRow } from '@/lib/api'
import { shortDay } from '@/lib/dates'
import { FLAG_LOOK, HABIT_FLAGS } from '@/lib/habitFlags'
import {
  frequencyLabel,
  ownDayFreeze,
  ROW_ACTION_LABEL,
  type RowAction,
  rowActions,
  streakLabel,
} from '@/lib/habits'
import { cn, todayIso } from '@/lib/utils'

import { TIME_OF_DAY_ICON } from './HabitBadges'

/** What a habit's menu can do; the Habits page does the writes. */
export type HabitMenuHandlers = {
  onFlag: (slug: string, flag: HabitFlag | null) => void
  onDay: (slug: string, day: string, action: RowAction) => void
  onSelect: (slug: string | null) => void
  onArchive: (slug: string) => void
}

const NO_FLAG = 'none'

/**
 * A habit's own menu on the Habits page: right-click a habit in the list or the calendar (long
 * press on a phone, or the Menu key). Flag it Priority, Watch, or Steady; answer or freeze the day
 * you're looking at; show only this habit; open its page; archive it. `children` is the habit's
 * button or link, which keeps its own click.
 */
export function HabitMenu({
  row,
  day,
  freezes,
  selected,
  search,
  handlers,
  children,
}: {
  row: HabitSpanRow
  /** The day the page is looking at (`?on=`, else today). */
  day: string
  freezes: HabitFreeze[]
  /** Whether the page is narrowed to this habit. */
  selected: boolean
  search: string
  handlers: HabitMenuHandlers
  children: ReactElement
}) {
  const navigate = useNavigate()
  const { habit } = row
  const slug = habit.slug
  const Icon = TIME_OF_DAY_ICON[habit.time_of_day]
  const flag = habit.flag ?? null
  const streak = streakLabel(row.streak)
  const result = row.days.find((one) => one.day === day)
  const dayActions =
    result === undefined || result.status === 'not_scheduled' || result.status === 'upcoming'
      ? []
      : rowActions(result, ownDayFreeze(freezes, slug, day) !== undefined).filter(
          (action) => action !== 'open',
        )
  const dayWord = day === todayIso() ? 'Today' : shortDay(day)

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label={`${habit.name} menu`}>
        <div className="flex items-center gap-2.5 px-2.5 pt-1.5 pb-2">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--glass-fill-hover)] text-muted"
            aria-hidden
          >
            <Icon className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold">{habit.name}</span>
            <span className="truncate text-xs text-muted">
              {frequencyLabel(habit.rule)}
              {streak !== null && ` · ${streak}`}
            </span>
          </span>
        </div>
        <ContextMenuSeparator />
        <ContextMenuLabel>Flag</ContextMenuLabel>
        <ContextMenuRadioGroup
          value={flag ?? NO_FLAG}
          onValueChange={(value) =>
            handlers.onFlag(slug, value === NO_FLAG ? null : (value as HabitFlag))
          }
        >
          {HABIT_FLAGS.map((one) => {
            const look = FLAG_LOOK[one]
            const FlagIcon = look.icon
            return (
              <ContextMenuRadioItem key={one} value={one} className="min-h-11 py-1.5">
                <FlagIcon className={cn('size-4 shrink-0', look.text)} aria-hidden />
                <span className="flex flex-col">
                  <span className="font-medium">{look.label}</span>
                  <span className="text-xs text-muted">{look.hint}</span>
                </span>
              </ContextMenuRadioItem>
            )
          })}
          {flag !== null && (
            <ContextMenuRadioItem value={NO_FLAG} className="text-muted">
              <span className="size-4 shrink-0" aria-hidden />
              No flag
            </ContextMenuRadioItem>
          )}
        </ContextMenuRadioGroup>
        {dayActions.length > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel>{dayWord}</ContextMenuLabel>
            <ContextMenuGroup>
              {dayActions.map((action) => (
                <ContextMenuItem key={action} onSelect={() => handlers.onDay(slug, day, action)}>
                  <DayActionIcon action={action} />
                  {ROW_ACTION_LABEL[action]}
                </ContextMenuItem>
              ))}
            </ContextMenuGroup>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => handlers.onSelect(selected ? null : slug)}>
          {selected ? (
            <FilterX className="size-4 text-muted" aria-hidden />
          ) : (
            <Filter className="size-4 text-muted" aria-hidden />
          )}
          {selected ? 'Show all habits' : 'Show only this habit'}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => navigate({ pathname: `/habit/${slug}`, search })}>
          <ArrowUpRight className="size-4 text-muted" aria-hidden />
          Open habit
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => handlers.onArchive(slug)} className="text-muted">
          <Archive className="size-4" aria-hidden />
          Archive
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** A small mark beside a day action, in the colour its day bar would turn. */
function DayActionIcon({ action }: { action: RowAction }) {
  if (action === 'freeze' || action === 'unfreeze') {
    return <Snowflake className="size-4 text-cyan" aria-hidden />
  }
  const tone =
    action === 'mark_done'
      ? 'bg-data-good'
      : action === 'mark_not_done'
        ? 'bg-data-bad/70'
        : 'bg-muted/50'
  return (
    <span className="grid size-4 place-items-center" aria-hidden>
      <span className={cn('h-2 w-3.5 rounded-full', tone)} />
    </span>
  )
}
