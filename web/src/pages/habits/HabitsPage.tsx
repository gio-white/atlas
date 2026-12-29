import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import type { HabitMenuHandlers } from '@/components/habits/HabitMenu'
import { HabitSheet } from '@/components/habits/HabitSheet'
import { HabitStats } from '@/components/habits/HabitStats'
import { HabitsHeader } from '@/components/habits/HabitsHeader'
import { HabitMatrix } from '@/components/habits/matrix/HabitMatrix'
import { NewHabitButton } from '@/components/habits/NewHabitButton'
import { PhoneHabits, PhoneHabitsBar } from '@/components/habits/PhoneHabits'
import { useDayActions } from '@/components/habits/useDayActions'
import { PageError, PageLoading } from '@/components/PageState'
import {
  ApiError,
  archiveHabit,
  type HabitDayResult,
  type HabitFlag,
  type HabitsSpanView,
  setHabitFlag,
} from '@/lib/api'
import { useAsOf } from '@/lib/asOf'
import { priorityFirst } from '@/lib/habitFlags'
import { HABITS_CHANGED_EVENT, mondayOf, notifyHabitsChanged } from '@/lib/habits'
import {
  HABIT_FILTER_PARAM,
  HABIT_SPAN_PARAM,
  monthStart,
  monthSteps,
  parseSpan,
} from '@/lib/habitsPage'
import { type HabitsLoaded, loadHabitsPage, viewKey } from '@/lib/pageViews'
import { weekSteps } from '@/lib/thisWeek'
import { usePhone } from '@/lib/useMediaQuery'
import { useNewest } from '@/lib/useNewest'
import { useReturn } from '@/lib/useReturn'
import { todayIso } from '@/lib/utils'
import { useRememberedView } from '@/lib/viewCache'

type Loaded = HabitsLoaded

/** The way to the week or month before and after the one shown. */
const stepsOf = (view: HabitsSpanView, today: string) =>
  view.span === 'month' ? monthSteps(view.start, today) : weekSteps(view.start, today)

/**
 * Habits: one page over the background you chose for Home. The main element is the matrix
 * (`HabitMatrix`): the `?on=` week, or with the Week / Month switch (`?view=month`) its month,
 * one Liquid Glass row per habit with a pill per day and a ring for the target. Open a habit's
 * detail from its row (`?habit=`): under the row on a wide screen, as a bottom sheet on a phone;
 * the stats under the matrix narrow to it. Archived habits are listed at the bottom. Right-click
 * a habit (long press on a phone) for its menu: flag it Priority, Watch, or Steady (Priority
 * habits are listed first), answer or freeze the day, open it, or archive it. A phone has its own
 * views of the same data (`PhoneHabits`), Today first.
 */
export function HabitsPage() {
  const asOf = useAsOf()
  const [params, setParams] = useSearchParams()
  const phone = usePhone()
  const span = parseSpan(params.get(HABIT_SPAN_PARAM))
  // A phone opens on today's ticks, which come from the week.
  const phoneView = params.get(HABIT_SPAN_PARAM) === null ? 'today' : span
  const [loaded, setLoaded] = useRememberedView<Loaded>(viewKey.habits(span, asOf))
  const [error, setError] = useState<string | null>(null)

  const begin = useNewest()
  const reload = useCallback(async () => {
    const newest = begin()
    const next = await loadHabitsPage(asOf, span)
    if (!newest()) return
    setLoaded(next)
    setError(null)
  }, [asOf, span, begin, setLoaded])

  useEffect(() => {
    let cancelled = false
    reload().catch((caught: unknown) => {
      if (!cancelled) {
        setError(caught instanceof ApiError ? caught.message : 'Couldn’t load your habits.')
      }
    })
    return () => {
      cancelled = true
    }
  }, [reload])

  // Something changed here or, when you come back to the tab, elsewhere.
  const refresh = useCallback(() => void reload().catch(() => undefined), [reload])
  useReturn(refresh)
  useEffect(() => {
    window.addEventListener(HABITS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(HABITS_CHANGED_EVENT, refresh)
  }, [refresh])

  const actions = useDayActions(reload)

  const [menuError, setMenuError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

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
    const frequencyOf = (habitSlug: string) =>
      view.rows.find((row) => row.habit.slug === habitSlug)?.habit.rule.frequency
    // Your last ticks, before the server has answered.
    const shown = {
      ...view,
      rows: view.rows.map((row) => ({
        ...row,
        days: row.days.map((result) => actions.shown(row.habit.slug, result)),
      })),
    }
    const toggle = (habitSlug: string, result: HabitDayResult) =>
      actions.toggle(habitSlug, result, view.as_of, frequencyOf(habitSlug))
    const handlers: HabitMenuHandlers = {
      onFlag: (habitSlug, flag) => void flagHabit(habitSlug, flag),
      onDay: (habitSlug, day, action) => actions.act(habitSlug, day, action, freezes),
      onSelect: (next) => setParam(HABIT_FILTER_PARAM, next),
      onArchive: (habitSlug) => void archive(habitSlug),
    }
    const today = todayIso()
    const wanted = params.get(HABIT_FILTER_PARAM)
    const opened = view.rows.find((row) => row.habit.slug === wanted) ?? null
    const slug = opened?.habit.slug ?? null
    const month = view.span === 'month'
    const steps = stepsOf(view, today)
    const current = month ? view.start === monthStart(today) : view.start === mondayOf(today)
    const editingHabit = view.rows.find((row) => row.habit.slug === editing)?.habit
    body = (
      <div className="flex min-w-0 flex-col gap-5">
        {actions.error !== null && <PageError message={actions.error} />}
        {menuError !== null && <PageError message={menuError} />}
        {view.rows.length === 0 ? (
          <Glass
            as="section"
            variant="panel"
            radius={32}
            className="relative flex flex-col items-center gap-3 rounded-card px-4 py-10 text-center"
          >
            <p className="font-medium text-ink">No habits yet</p>
            <p className="text-sm text-muted">Habits you add show here, day by day.</p>
            <NewHabitButton size="sm" />
          </Glass>
        ) : phone ? (
          <PhoneHabits
            view={phoneView}
            shown={shown}
            freezes={freezes}
            search={search}
            menu={handlers}
            isBusy={actions.isBusy}
            onToggle={toggle}
            open={slug}
            onOpen={(next) => setParam(HABIT_FILTER_PARAM, next)}
            onEdit={setEditing}
            onArchive={(habitSlug) => void archive(habitSlug)}
            onChanged={reload}
          />
        ) : (
          <>
            <HabitMatrix
              span={view.span}
              start={view.start}
              end={view.end}
              today={view.as_of}
              rows={shown.rows}
              freezes={freezes}
              search={search}
              steps={{ ...steps, current }}
              onStep={(day) => setParam('on', day)}
              onSpan={(next) => setParam(HABIT_SPAN_PARAM, next === 'week' ? null : next)}
              isBusy={actions.isBusy}
              onToggle={toggle}
              onAction={(habitSlug, day, action) => actions.act(habitSlug, day, action, freezes)}
              paint={{
                preview: (habitSlug, result, mode) =>
                  actions.previewPaint(habitSlug, result, mode, view.as_of, frequencyOf(habitSlug)),
                commit: (habitSlug, results, mode) =>
                  void actions.commitPaint(habitSlug, results, mode),
              }}
              handlers={handlers}
              open={slug}
              onOpen={(next) => setParam(HABIT_FILTER_PARAM, next)}
              onEdit={setEditing}
              onArchive={(habitSlug) => void archive(habitSlug)}
              onChanged={reload}
            />
            <HabitStats view={view} slug={slug} today={view.as_of} />
          </>
        )}
        {archived.length > 0 && (
          <section aria-label="Archived" className="flex flex-wrap items-center gap-2 px-1">
            <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Archived</h2>
            {archived.map((habit) => (
              <Link
                key={habit.slug}
                to={{ pathname: `/habit/${habit.slug}`, search }}
                className="rounded-full px-2.5 py-1 text-sm text-muted ring-1 ring-line ring-inset hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                {habit.name}
              </Link>
            ))}
          </section>
        )}
        <HabitSheet
          open={editingHabit !== undefined}
          onOpenChange={(next) => !next && setEditing(null)}
          habit={editingHabit}
          onSaved={() => {
            notifyHabitsChanged()
            setEditing(null)
          }}
        />
      </div>
    )
  }

  if (phone)
    return (
      <div className="phone-page">
        <h2 className="sr-only">Habits</h2>
        <NewHabitButton menuOnly />
        <PhoneHabitsBar
          view={phoneView}
          onView={(next) => setParam(HABIT_SPAN_PARAM, next === 'today' ? null : next)}
          shown={loaded?.view ?? null}
          steps={loaded === null ? null : stepsOf(loaded.view, todayIso())}
          onStep={(day) => setParam('on', day)}
        />
        {body}
      </div>
    )

  return (
    <div className="flex flex-col gap-5">
      <HabitsHeader title="Habits" action={<NewHabitButton size="sm" />} />
      {body}
    </div>
  )
}
