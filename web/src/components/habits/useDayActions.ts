import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import {
  ApiError,
  clearHabitDay,
  createFreeze,
  deleteFreeze,
  type HabitDayResult,
  type HabitFreeze,
  setHabitDay,
} from '@/lib/api'
import { type PaintMode, paintChanges, paintedResult } from '@/lib/habitMatrix'
import { ownDayFreeze, type RowAction } from '@/lib/habits'

/**
 * The writes behind a habit's day, shared by the Habits page's calendar, Home's Habits card, and the habit page:
 * ticking, the row menu's actions, then `reload`. `busy` is the `slug:day` being saved; a failed
 * write leaves its message in `error`.
 *
 * Ticking a day Done shows at once: `shown` gives the day as Done while the write is on its way,
 * and the rest (streak, progress, counts) follows when the server answers. Only Done is shown
 * ahead, because it is the one answer known before the server judges the day; unticking and the
 * menu's actions dim the day until the server answers.
 *
 * A drag across the Habits matrix paints several days: `previewPaint` shows each at once and
 * `commitPaint` saves the stroke together, then reloads once.
 */
export function useDayActions(reload: () => Promise<void>) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ticked, setTicked] = useState<string | null>(null)
  /** Days a drag painted, shown as painted until the server answers (`slug:day` → result). */
  const [painted, setPainted] = useState<ReadonlyMap<string, HabitDayResult>>(new Map())

  async function run(key: string, write: () => Promise<unknown>, ahead = false) {
    if (ahead) setTicked(key)
    else setBusy(key)
    setError(null)
    try {
      await write()
      await reload()
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : 'Couldn’t save that. Try again.')
    } finally {
      if (ahead) setTicked(null)
      else setBusy(null)
    }
  }

  /** Tick a habit you tick: a Done day's mark is removed, any other day becomes Done. */
  function toggle(slug: string, result: HabitDayResult) {
    const key = `${slug}:${result.day}`
    if (busy === key || ticked === key) return
    if (result.status === 'done') void run(key, () => clearHabitDay(slug, result.day))
    else void run(key, () => setHabitDay(slug, result.day, 'done'), true)
  }

  /** Show one painted day at once (the drag's pop), before `commitPaint` saves the stroke. */
  function previewPaint(slug: string, result: HabitDayResult, mode: PaintMode, today: string) {
    if (!paintChanges(mode, result)) return
    setPainted((before) =>
      new Map(before).set(`${slug}:${result.day}`, paintedResult(result, mode, today)),
    )
  }

  /** Save a drag's days in one go and reload once: ticks become Done, clears remove the tick. */
  async function commitPaint(slug: string, results: HabitDayResult[], mode: PaintMode) {
    const changed = results.filter((result) => paintChanges(mode, result))
    if (changed.length === 0) return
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
      setPainted((before) => {
        const next = new Map(before)
        for (const result of changed) next.delete(`${slug}:${result.day}`)
        return next
      })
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
    busy,
    error,
    toggle,
    previewPaint,
    commitPaint,
    act,
    isBusy: (slug: string, day: string) => busy === `${slug}:${day}`,
    /** The day as it shows: Done at once while a tick is being saved. */
    shown: (slug: string, result: HabitDayResult): HabitDayResult =>
      painted.get(`${slug}:${result.day}`) ??
      (ticked === `${slug}:${result.day}` ? { ...result, status: 'done', reason: null } : result),
  }
}
