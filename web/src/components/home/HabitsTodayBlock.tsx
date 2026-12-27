import { ListChecks } from 'lucide-react'
import { useState } from 'react'

import { HabitDayList } from '@/components/habits/HabitDayList'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError } from '@/components/PageState'
import { Button } from '@/components/ui/button'
import {
  getHabitsDay,
  getHabitsSpan,
  type Habit,
  type HabitFreeze,
  type HabitsDay,
  type HabitsSpanView,
  listFreezes,
  listHabits,
} from '@/lib/api'
import { dayCountLabel } from '@/lib/habits'
import {
  homeHabits,
  homeTiles,
  NARROW_HABITS,
  readHomeHabits,
  saveHomeHabits,
} from '@/lib/homeHabits'
import { habitsLoaded, viewKey } from '@/lib/pageViews'
import { EXTRA_WIDE, useMediaQuery } from '@/lib/useMediaQuery'
import { cn, todayIso } from '@/lib/utils'
import { keepView } from '@/lib/viewCache'

import { HabitChooser, HabitTiles } from './HabitTiles'
import { BlockEmpty, HomeBlock } from './HomeBlock'

/** What Home's Habits block reads: the Day tab's view of the day, the week holding it (for
 * the tiles), the freezes (for Unfreeze), and whether any active habit exists (for the empty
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
  return habitsToday(day, view, week, freezes, habits)
}

/** The Habits card's part of Home from its reads. */
export function habitsToday(
  day: string,
  view: HabitsDay,
  week: HabitsSpanView | null,
  freezes: HabitFreeze[],
  habits: Habit[],
): HabitsToday {
  // Habits opens on the same week.
  if (week !== null) keepView(viewKey.habits('week', day), habitsLoaded(week, freezes, habits))
  return { view, week, freezes, hasHabits: habits.some((habit) => habit.archived_at === null) }
}

/**
 * Home's Habits block: square tiles (`HabitTiles`), three by two, or four by two from xl once there
 * are more than six; **Choose** picks which. Press a tile's ring to tick it for the day Home shows,
 * its name for the habit's detail; past the places there are, the last tile opens the full set.
 * With four columns the card carries `habits-wide`, for the row it sits in to give it more room. If the week cannot load it lists the day's scheduled habits instead
 * (`HabitDayList`). The count beside the heading covers every habit of the day, not only the tiles.
 * After a change `onChanged` reloads Home, so Habits kept in This week so far follows.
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
  const [chosen, setChosen] = useState(readHomeHabits)
  const wide = useMediaQuery(EXTRA_WIDE)
  const view = habits?.view
  const week = habits?.week ?? null
  const tiles =
    week === null || week.rows.length === 0
      ? null
      : homeTiles(week.rows, chosen, wide ? undefined : NARROW_HABITS)
  // While you choose, the card keeps the columns it had, so its width does not follow each tick.
  const [held, setHeld] = useState<3 | 4 | null>(null)
  const choosing = held !== null

  function choose(slugs: string[]) {
    setChosen(slugs)
    saveHomeHabits(slugs)
  }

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
      control={
        tiles !== null && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-pressed={choosing}
            onClick={() => setHeld(choosing ? null : tiles.columns)}
          >
            {/* Both words keep their room, so the button never changes width. */}
            <span className="grid">
              <span className={cn('col-start-1 row-start-1', choosing && 'invisible')}>Choose</span>
              <span className={cn('col-start-1 row-start-1', !choosing && 'invisible')}>Ready</span>
            </span>
          </Button>
        )
      }
      search={search}
      unavailable={habits === null}
      className={cn((held ?? tiles?.columns) === 4 && 'habits-wide', className)}
    >
      {habits === null || view === undefined ? null : !habits.hasHabits ? (
        <div className="flex flex-col items-start gap-2">
          <BlockEmpty>No habits yet</BlockEmpty>
          <NewHabitButton size="sm" />
        </div>
      ) : week !== null && tiles !== null ? (
        <div className="@container flex min-h-0 flex-1 flex-col gap-3">
          {actions.error !== null && <PageError message={actions.error} />}
          {choosing ? (
            <div className="scroll-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-6 lg:max-h-[24rem]">
              <HabitChooser
                rows={week.rows}
                shown={homeHabits(week.rows, chosen).map((row) => row.habit.slug)}
                onChange={choose}
              />
            </div>
          ) : tiles.rows.length === 0 ? (
            <BlockEmpty>No habits on Home. Press Choose to pick up to eight.</BlockEmpty>
          ) : (
            <HabitTiles
              week={week}
              tiles={tiles}
              day={view.day}
              freezes={habits.freezes}
              actions={actions}
              search={search}
              onChanged={onChanged}
            />
          )}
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
          <HabitDayList view={view} freezes={habits.freezes} actions={actions} compact />
        </div>
      )}
    </HomeBlock>
  )
}
