// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { getHome, setHabitDay } from '@/lib/api'
import { resetLink } from '@/lib/offline'
import { loadHome } from '@/pages/HomePage'
import { fakeCaches } from '@/test/fakeCaches'

const DAY = '2026-12-27'
const habit = { slug: 'read', name: 'Read', rule: { frequency: 'every_day' }, archived_at: null }
const open = { day: DAY, status: 'open', reason: null, value: null }
const kept = { done: 4, target: 7, share: 0.57 }
const HOME = {
  habits_day: {
    day: DAY,
    done: 0,
    total: 1,
    week: [],
    rows: [{ habit, result: open, streak: { count: 2, period: 'day' }, progress: null }],
  },
  habits_week: {
    as_of: DAY,
    rows: [{ habit, days: [open], streak: { count: 2, period: 'day' }, target: null }],
    kept,
  },
  freezes: [],
  habits: [habit],
  week: { habits_kept: 4 },
  challenges: { active: [{ id: 1 }] },
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('caches', fakeCaches())
  resetLink()
})

afterEach(() => {
  resetLink()
  vi.unstubAllGlobals()
})

it('keeps the habits, the week and the challenges after a tick without the computer', async () => {
  let on = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!on) throw new TypeError('refused')
      return new Response(JSON.stringify(HOME))
    }),
  )
  await getHome(DAY)
  await vi.waitFor(() => expect(localStorage.getItem('atlas-in-touch')).not.toBeNull())
  on = false
  await setHabitDay('read', DAY, 'done')

  const after = await loadHome(DAY, ['habits', 'week', 'challenges'])
  expect(Object.keys(after)).toEqual(['habits', 'week', 'challenges'])
  expect(JSON.stringify(after.habits)).toContain('"status":"done"')
  expect(after.week).toEqual(HOME.week)
  expect(after.challenges).toEqual(HOME.challenges)
})
