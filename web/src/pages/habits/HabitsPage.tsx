import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { Glass } from '@/components/glass/Glass'
import { HabitCalendar } from '@/components/habits/HabitCalendar'
import { HabitListPanel } from '@/components/habits/HabitListPanel'
import type { HabitMenuHandlers } from '@/components/habits/HabitMenu'
import { HabitStats } from '@/components/habits/HabitStats'
import { HabitsHeader } from '@/components/habits/HabitsHeader'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError, PageLoading } from '@/components/PageState'
import {
  ApiError,
  archiveHabit,
  getHabitsSpan,
  type Habit,
  type HabitFlag,
  type HabitFreeze,
  type HabitSpan,
  type HabitsSpanView,
  listFreezes,
  listHabits,
  setHabitFlag,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { priorityFirst } from '@/lib/habitFlags'
import { HABITS_CHANGED_EVENT, mondayOf } from '@/lib/habits'
import {
  HABIT_FILTER_PARAM,
  HABIT_SPAN_PARAM,
  monthStart,
  monthSteps,
  parseSpan,
} from '@/lib/habitsPage'
import { weekSteps } from '@/lib/thisWeek'
import { cn, todayIso } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

type Loaded = { view: HabitsSpanView; freezes: HabitFreeze[]; archived: Habit[] }

/**
 * Habits: one page over the background you chose for Home. On the left, a glass panel lists the
 * habits you track, with New habit; picking one narrows the page to it (`?habit=`), picking it
 * again shows every habit. The main element is the calendar of the `?on=` week, or with the
 * Week / Month switch (`?view=month`) its month, each day a bar filled with colour and each
 * habit's target and pace on the right. Completion stats sit under it. Changing the span or the
 * period fades the new one in, and the layout eases to its new sizes. Right-click a habit (long
 * press on a phone) for its menu: flag it Priority, Watch, or Steady (Priority habits are listed
 * first), answer or freeze the day, narrow the page to it, open it, or archive it.
 */
export function HabitsPage() {
  const asOf = useAsOf()
  const [params, setParams] = useSearchParams()
  const span = parseSpan(params.get(HABIT_SPAN_PARAM))
  const [loaded, setLoaded] = useRememberedView<Loaded>(`habits:${span}:${asOf}`)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (day: string, which: HabitSpan): Promise<Loaded> => {
    const [view, freezes, habits] = await Promise.all([
      getHabitsSpan(which, day),
      listFreezes(),
      listHabits(),
    ])
    return { view, freezes, archived: habits.filter((habit) => habit.archived_at !== null) }
  }, [])

  useEffect(() => {
    let cancelled = false
    load(asOf, span)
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
  }, [asOf, span, load, setLoaded])

  useEffect(() => {
    function refresh() {
      load(asOf, span)
        .then(setLoaded)
        .catch(() => undefined)
    }
    window.addEventListener(HABITS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, refresh)
  }, [asOf, span, load, setLoaded])

  const actions = useDayActions(async () => {
    setLoaded(await load(asOf, span))
  })

  const [menuError, setMenuError] = useState<string | null>(null)

  async function reload() {
    setLoaded(await load(asOf, span))
  }

  /** Flag at once on screen, then save; a failed save puts back what the server has. */
  async function flagHabit(slug: string, flag: HabitFlag | null) {
    setMenuError(null)
    setLoaded((current) =>
      current === null
        ? current
        : {
            ...current,
            view: {
              ...current.view,
              rows: current.view.rows.map((row) =>
                row.habit.slug === slug ? { ...row, habit: { ...row.habit, flag } } : row,
              ),
            },
          },
    )
    try {
      await setHabitFlag(slug, flag)
    } catch (caught: unknown) {
      setMenuError(caught instanceof ApiError ? caught.message : 'Couldn’t save that flag.')
      await reload().catch(() => undefined)
    }
  }

  async function archive(slug: string) {
    setMenuError(null)
    try {
      await archiveHabit(slug)
      if (params.get(HABIT_FILTER_PARAM) === slug) setParam(HABIT_FILTER_PARAM, null)
      await reload()
    } catch (caught: unknown) {
      setMenuError(caught instanceof ApiError ? caught.message : 'Couldn’t archive that habit.')
    }
  }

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
    const { freezes, archived } = loaded
    const view = { ...loaded.view, rows: priorityFirst(loaded.view.rows) }
    const handlers: HabitMenuHandlers = {
      onFlag: (habitSlug, flag) => void flagHabit(habitSlug, flag),
      onDay: (habitSlug, day, action) => actions.act(habitSlug, day, action, freezes),
      onSelect: (next) => setParam(HABIT_FILTER_PARAM, next),
      onArchive: (habitSlug) => void archive(habitSlug),
    }
    const today = todayIso()
    const wanted = params.get(HABIT_FILTER_PARAM)
    const filtered = view.rows.find((row) => row.habit.slug === wanted) ?? null
    const slug = filtered?.habit.slug ?? null
    const month = view.span === 'month'
    const steps = month ? monthSteps(view.start, today) : weekSteps(view.start, today)
    const current = month ? view.start === monthStart(today) : view.start === mondayOf(today)
    body = (
      <div
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-5 lg:items-start motion-safe:transition-[grid-template-columns] motion-safe:duration-200',
          month
            ? 'lg:grid-cols-[12.5rem_minmax(0,1fr)] xl:grid-cols-[13.5rem_minmax(0,1fr)]'
            : 'lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16.5rem_minmax(0,1fr)]',
        )}
      >
        <HabitListPanel
          rows={view.rows}
          archived={archived}
          selected={slug}
          search={search}
          day={view.as_of}
          freezes={freezes}
          handlers={handlers}
          compact={month}
        />
        <div className="flex min-w-0 flex-col gap-5">
          {actions.error !== null && <PageError message={actions.error} />}
          {menuError !== null && <PageError message={menuError} />}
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
              <HabitCalendar
                span={view.span}
                start={view.start}
                end={view.end}
                today={view.as_of}
                rows={(filtered === null ? view.rows : [filtered]).map((row) => ({
                  ...row,
                  days: row.days.map((result) => actions.shown(row.habit.slug, result)),
                }))}
                freezes={freezes}
                search={search}
                filtered={filtered}
                steps={{ ...steps, current }}
                onStep={(day) => setParam('on', day)}
                onSpan={(next) => setParam(HABIT_SPAN_PARAM, next === 'week' ? null : next)}
                isBusy={actions.isBusy}
                onToggle={actions.toggle}
                onAction={(habitSlug, day, action) => actions.act(habitSlug, day, action, freezes)}
                handlers={handlers}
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
      <HabitsHeader
        search={search}
        action={
          <div className="lg:hidden">
            <NewHabitButton size="sm" />
          </div>
        }
      />
      {body}
    </div>
  )
}
