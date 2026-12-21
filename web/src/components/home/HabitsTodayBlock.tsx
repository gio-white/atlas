import { ListChecks } from 'lucide-react'

import { HabitDayList } from '@/components/habits/HabitDayList'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError } from '@/components/PageState'
import {
  getHabitsDay,
  getHabitsSpan,
  type HabitFreeze,
  type HabitsDay,
  type HabitsSpanView,
  listFreezes,
  listHabits,
} from '@/lib/api'
import { dayCountLabel } from '@/lib/habits'
import { todayIso } from '@/lib/utils'

import { HabitsMiniMatrix } from './HabitsMiniMatrix'
import { BlockEmpty, HomeBlock } from './HomeBlock'

/** What Home's Habits block reads: the Day tab's view of the day, the week holding it (for the
 * mini matrix), the freezes (for Unfreeze), and whether any active habit exists (for the empty
 * state). */
export type HabitsToday = {
  view: HabitsDay
  week?: HabitsSpanView | null
  freezes: HabitFreeze[]
  hasHabits: boolean
}

export async function loadHabitsToday(day: string): Promise<HabitsToday> {
  const [view, week, freezes, habits] = await Promise.all([
    getHabitsDay(day),
    getHabitsSpan('week', day).catch(() => null),
    listFreezes(),
    listHabits(),
  ])
  return { view, week, freezes, hasHabits: habits.some((habit) => habit.archived_at === null) }
}

/**
 * Home's Habits block (habits brief §10). With the week loaded it is a small Habits matrix
 * (`HabitsMiniMatrix`): each habit's week as pills, tap a day to tick it, tap a name for the
 * habit's detail. Otherwise it lists the "As of" day's scheduled habits in the Day tab's
 * groups and order, with "3 of 6 done" beside the heading, which opens Habits → Day. Rows act as
 * on the Day tab: the icon ticks a habit you tick, the name opens the row menu. The count beside the
 * heading is the card's only total. A streak is orange while today could still break it. After a change
 * `onChanged` reloads Home, so Habits kept in This week so far follows.
 */
export function HabitsTodayBlock({
  habits,
  search,
  onChanged,
  className,
}: {
  habits: HabitsToday | null
  search: string
  onChanged: () => Promise<void>
  className?: string
}) {
  const actions = useDayActions(onChanged)
  const view = habits?.view
  return (
    <HomeBlock
      id="habits"
      title="Habits"
      icon={ListChecks}
      tone="accent"
      to="/habits"
      aside={
        view !== undefined && view.total > 0 ? dayCountLabel(view.done, view.total) : undefined
      }
      search={search}
      unavailable={habits === null}
      className={className}
    >
      {habits === null || view === undefined ? null : !habits.hasHabits ? (
        <div className="flex flex-col items-start gap-2">
          <BlockEmpty>No habits yet</BlockEmpty>
          <NewHabitButton size="sm" />
        </div>
      ) : view.rows.length === 0 ? (
        <BlockEmpty>
          {view.day === todayIso()
            ? 'No habits scheduled today.'
            : 'No habits scheduled on this day.'}
        </BlockEmpty>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {actions.error !== null && <PageError message={actions.error} />}
          {/* Where Home gives the card a fixed height (the field of view), the list scrolls
              inside it instead of stretching the card. */}
          <div className="scroll-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-6">
            {habits.week ? (
              <HabitsMiniMatrix
                week={habits.week}
                freezes={habits.freezes}
                actions={actions}
                onChanged={onChanged}
              />
            ) : (
              <HabitDayList view={view} freezes={habits.freezes} actions={actions} compact />
            )}
          </div>
        </div>
      )}
    </HomeBlock>
  )
}
