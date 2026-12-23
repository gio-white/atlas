import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import {
  ApiError,
  clearHabitDay,
  createFreeze,
  deleteFreeze,
  type HabitDayResult,
  type HabitFreeze,
  type HabitFrequency,
  setHabitDay,
} from '@/lib/api'
import { type PaintMode, paintChanges, paintedResult, paintModeFor } from '@/lib/habitMatrix'
import { ownDayFreeze, type RowAction } from '@/lib/habits'

const NO_DAYS: ReadonlySet<string> = new Set()

/**
 * The writes behind a habit's day, shared by the Habits page's calendar, Home's Habits card, and the habit page:
 * ticking, the row menu's actions, then `reload`. `isBusy` says a day is being saved; a failed
 * write leaves its message in `error`.
 *
 * Ticking and unticking a habit you tick show at once: `shown` gives the day as it will be while
 * the write is on its way, and the rest (streak, progress, counts) follows when the server answers.
 * Both are known before the server judges the day (`paintedResult`); the menu's actions, which can
 * hand a day back to your data, dim it until the server answers.
 *
 * A drag across the Habits matrix paints several days: `previewPaint` shows each at once and
 * `commitPaint` saves the stroke together, then reloads once.
 */
export function useDayActions(reload: () => Promise<void>) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [busy, setBusy] = useState<ReadonlySet<string>>(NO_DAYS)
  const [error, setError] = useState<string | null>(null)
  /** Days ticked, unticked or painted by a drag, shown so until the server answers (`slug:day` → result). */
  const [painted, setPainted] = useState<ReadonlyMap<string, HabitDayResult>>(new Map())

  // Days saved while others are still on their way keep showing what you did until the last one is
  // settled: only that one's reload is sure to hold them all.
  const saving = useRef(0)
  /** Those days being saved; a stroke still being drawn is not among them. */
  const committed = useRef(new Set<string>())
  function settle() {
    saving.current -= 1
    if (saving.current > 0) return
    setBusy(NO_DAYS)
    const done = committed.current
    committed.current = new Set()
    setPainted((before) => new Map([...before].filter(([day]) => !done.has(day))))
  }

  /** Save one day. With `ahead` it shows as that result at once; without, it dims. */
  async function run(key: string, write: () => Promise<unknown>, ahead?: HabitDayResult) {
    saving.current += 1
    if (ahead === undefined) setBusy((days) => new Set(days).add(key))
    else {
      committed.current.add(key)
      setPainted((before) => new Map(before).set(key, ahead))
    }
    setError(null)
    try {
      await write()
      await reload()
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save that. Try again.')
      const others = <T>(days: Iterable<T>, keyOf: (item: T) => string) =>
        [...days].filter((item) => keyOf(item) !== key)
      if (ahead === undefined) setBusy((days) => new Set(others(days, (day) => day)))
      else setPainted((before) => new Map(others(before, ([day]) => day)))
    } finally {
      settle()
    }
  }

  /** Tick or untick a habit you tick: a Done day's mark is removed, any other day becomes Done.
   * `today` is the day the screen judges as today. */
  function toggle(slug: string, result: HabitDayResult, today: string, frequency?: HabitFrequency) {
    const key = `${slug}:${result.day}`
    if (busy.has(key) || committed.current.has(key)) return
    const mode = paintModeFor(result)
    void run(
      key,
      () =>
        mode === 'tick' ? setHabitDay(slug, result.day, 'done') : clearHabitDay(slug, result.day),
      paintedResult(result, mode, today, frequency),
    )
  }

  /** Show one painted day at once (the drag's pop), before `commitPaint` saves the stroke. */
  function previewPaint(
    slug: string,
    result: HabitDayResult,
    mode: PaintMode,
    today: string,
    frequency?: HabitFrequency,
  ) {
    if (!paintChanges(mode, result)) return
    setPainted((before) =>
      new Map(before).set(`${slug}:${result.day}`, paintedResult(result, mode, today, frequency)),
    )
  }

  /** Save a drag's days in one go and reload once: ticks become Done, clears remove the tick. */
  async function commitPaint(slug: string, results: HabitDayResult[], mode: PaintMode) {
    const changed = results.filter((result) => paintChanges(mode, result))
    if (changed.length === 0) return
    saving.current += 1
    for (const result of changed) committed.current.add(`${slug}:${result.day}`)
    setError(null)
    try {
      await Promise.all(
        changed.map((result) =>
          mode === 'tick' ? setHabitDay(slug, result.day, 'done') : clearHabitDay(slug, result.day),
        ),
      )
      await reload()
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save that. Try again.')
      await reload().catch(() => undefined)
    } finally {
      settle()
    }
  }

  function act(slug: string, day: string, action: RowAction, freezes: HabitFreeze[]) {
    const key = `${slug}:${day}`
    switch (action) {
      case 'mark_done':
        return void run(key, () => setHabitDay(slug, day, 'done'))
      case 'mark_not_done':
        return void run(key, () => setHabitDay(slug, day, 'not_done'))
      case 'use_data':
        return void run(key, () => clearHabitDay(slug, day))
      case 'freeze':
        return void run(key, () => createFreeze({ habit: slug, start_on: day, end_on: day }))
      case 'unfreeze': {
        const freeze = ownDayFreeze(freezes, slug, day)
        if (freeze !== undefined) void run(key, () => deleteFreeze(freeze.id))
        return
      }
      case 'open': {
        const on = params.get('on')
        return navigate({
          pathname: `/habit/${slug}`,
          search: on === null ? '' : new URLSearchParams({ on }).toString(),
        })
      }
    }
  }

  return {
    error,
    toggle,
    previewPaint,
    commitPaint,
    act,
    isBusy: (slug: string, day: string) => busy.has(`${slug}:${day}`),
    /** The day as it shows: as you left it while that is being saved. */
    shown: (slug: string, result: HabitDayResult): HabitDayResult =>
      painted.get(`${slug}:${result.day}`) ?? result,
  }
}
