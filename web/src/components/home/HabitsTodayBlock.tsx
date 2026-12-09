import { ListChecks } from 'lucide-react'

import { HabitDayList } from '@/components/habits/HabitDayList'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError } from '@/components/PageState'
import { getHabitsDay, type HabitFreeze, type HabitsDay, listFreezes, listHabits } from '@/lib/api'
import { formatPercent } from '@/lib/format'
import { dayCountLabel } from '@/lib/habits'
import { todayIso } from '@/lib/utils'

import { BlockEmpty, HomeBlock } from './HomeBlock'

/** What Home's Habits block reads: the Day tab's view of the day, the freezes (for Unfreeze),
 * and whether any active habit exists (for the empty state). */
export type HabitsToday = { view: HabitsDay; freezes: HabitFreeze[]; hasHabits: boolean }

export async function loadHabitsToday(day: string): Promise<HabitsToday> {
  const [view, freezes, habits] = await Promise.all([
    getHabitsDay(day),
    listFreezes(),
    listHabits(),
  ])
  return { view, freezes, hasHabits: habits.some((habit) => habit.archived_at === null) }
}

/** The day's share done as a large ring with the percentage inside. */
function DayRing({ done, total }: { done: number; total: number }) {
  const share = total === 0 ? 0 : done / total
  const radius = 15
  const circumference = 2 * Math.PI * radius
  return (
    <div className="relative flex size-24 shrink-0 items-center justify-center">
      <svg viewBox="0 0 36 36" className="size-24 -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={radius} fill="none" strokeWidth="3" className="stroke-raised" />
        {share > 0 && (
          <circle
            cx="18"
            cy="18"
            r={radius}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${share * circumference} ${circumference}`}
            className="stroke-accent-strong"
          />
        )}
      </svg>
      <span className="absolute font-display text-lg font-semibold text-ink tabular-nums">
        {formatPercent(share)}
      </span>
    </div>
  )
}

/**
 * Home's Habits block (habits brief §10): the "As of" day's scheduled habits in the Day tab's
 * groups and order, with "3 of 6 done" beside the heading, which opens Habits → Day. Rows act as
 * on the Day tab: the icon ticks a habit you tick, the name opens the row menu. A ring beside the
 * list shows the share done. After a change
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
          <div className="flex items-center gap-4">
            <DayRing done={view.done} total={view.total} />
            <p className="text-sm text-muted">
              {view.done === view.total
                ? 'All done for the day.'
                : `${view.total - view.done} still to go.`}
            </p>
          </div>
          {/* Where Home gives the card a fixed height (the field of view), the list scrolls
              inside it instead of stretching the card. */}
          <div className="scroll-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-6">
            <HabitDayList view={view} freezes={habits.freezes} actions={actions} compact />
          </div>
        </div>
      )}
    </HomeBlock>
  )
}
