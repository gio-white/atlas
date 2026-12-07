import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { Glass } from '@/components/glass/Glass'
import { HabitListPanel } from '@/components/habits/HabitListPanel'
import { HabitStats } from '@/components/habits/HabitStats'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { useDayActions } from '@/components/habits/useDayActions'
import { WeekCalendar } from '@/components/habits/WeekCalendar'
import { PageError, PageLoading } from '@/components/PageState'
import {
  ApiError,
  getHabitsWeek,
  type Habit,
  type HabitFreeze,
  type HabitsWeek,
  listFreezes,
  listHabits,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { HABITS_CHANGED_EVENT, mondayOf } from '@/lib/habits'
import { HABIT_FILTER_PARAM } from '@/lib/habitsPage'
import { weekSteps } from '@/lib/thisWeek'
import { todayIso } from '@/lib/utils'

type Loaded = { view: HabitsWeek; freezes: HabitFreeze[]; archived: Habit[] }

/**
 * Habits: one page over the background you chose for Home. On the left, a glass panel lists the
 * habits you track, with New habit; picking one narrows the page to it (`?habit=`), picking it
 * again shows every habit. The main element is the week's calendar, Monday to Sunday of the
 * `?on=` week, each day a bar filled with colour and each habit's target and pace on the right.
 * Completion stats sit under it.
 */
export function HabitsPage() {
  const asOf = useAsOf()
  const [params, setParams] = useSearchParams()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (day: string): Promise<Loaded> => {
    const [view, freezes, habits] = await Promise.all([
      getHabitsWeek(day),
      listFreezes(),
      listHabits(),
    ])
    return { view, freezes, archived: habits.filter((habit) => habit.archived_at !== null) }
  }, [])

  useEffect(() => {
    let cancelled = false
    load(asOf)
      .then((next) => {
        if (!cancelled) {
          setLoaded(next)
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof ApiError ? caught.message : 'Couldn’t load your habits.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [asOf, load])

  useEffect(() => {
    function refresh() {
      load(asOf)
        .then(setLoaded)
        .catch(() => undefined)
    }
    window.addEventListener(HABITS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, refresh)
  }, [asOf, load])

  const actions = useDayActions(async () => {
    setLoaded(await load(asOf))
  })

  const on = params.get('on')
  const search = on === null ? '' : new URLSearchParams({ on }).toString()

  function setParam(name: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(name)
    else next.set(name, value)
    setParams(next)
  }

  let body: ReactNode
  if (error !== null) body = <PageError message={error} />
  else if (loaded === null) body = <PageLoading />
  else {
    const { view, freezes, archived } = loaded
    const today = todayIso()
    const wanted = params.get(HABIT_FILTER_PARAM)
    const filtered = view.rows.find((row) => row.habit.slug === wanted) ?? null
    const slug = filtered?.habit.slug ?? null
    const steps = weekSteps(view.week_start, today)
    body = (
      <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start xl:grid-cols-[16.5rem_minmax(0,1fr)]">
        <HabitListPanel
          rows={view.rows}
          archived={archived}
          selected={slug}
          search={search}
          onSelect={(next) => setParam(HABIT_FILTER_PARAM, next)}
        />
        <div className="flex min-w-0 flex-col gap-5">
          {actions.error !== null && <PageError message={actions.error} />}
          {view.rows.length === 0 ? (
            <Glass
              as="section"
              variant="panel"
              radius={20}
              className="relative flex flex-col items-center gap-3 rounded-[20px] px-4 py-10 text-center"
            >
              <p className="font-medium text-ink">No habits yet</p>
              <p className="text-sm text-muted">Habits you add show here, day by day.</p>
              <NewHabitButton size="sm" />
            </Glass>
          ) : (
            <>
              <WeekCalendar
                weekStart={view.week_start}
                weekEnd={view.week_end}
                today={view.as_of}
                rows={filtered === null ? view.rows : [filtered]}
                freezes={freezes}
                search={search}
                filtered={filtered}
                steps={{ ...steps, current: view.week_start === mondayOf(today) }}
                onWeek={(day) => setParam('on', day)}
                isBusy={actions.isBusy}
                onToggle={actions.toggle}
                onAction={(habitSlug, day, action) => actions.act(habitSlug, day, action, freezes)}
              />
              <HabitStats view={view} slug={slug} today={view.as_of} />
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="relative isolate mx-auto flex w-full max-w-[1352px] flex-col gap-5">
      <ChosenBackdrop />
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Habits</h1>
        <div className="lg:hidden">
          <NewHabitButton size="sm" />
        </div>
      </div>
      {body}
    </div>
  )
}
