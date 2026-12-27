// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HabitsDay } from '@/lib/api'
import { ApiError, addToInbox, clearHabitDay, getHabitsDay, setHabitDay } from '@/lib/api'
import { isOffline, lastSavedDay, reachable, resetLink, save } from '@/lib/offline'
import { fakeCaches } from '@/test/fakeCaches'

const DAY = '2026-12-27'
const VIEW = `/views/habits/day?as_of=${DAY}`

function habitsDay(): HabitsDay {
  return {
    day: DAY,
    done: 0,
    total: 1,
    week: [],
    rows: [
      {
        habit: { slug: 'morning-run', name: 'Run at dawn', rule: { frequency: 'every_day' } },
        result: { day: DAY, status: 'open', reason: null, value: null },
        streak: { count: 3, period: 'day' },
        progress: null,
      },
    ],
  } as unknown as HabitsDay
}

type Sent = { path: string; method: string; once: string | null; body: string | null }

/** A computer that can be switched off, frozen, or lose its answers. */
function computer() {
  const state = { mode: 'on' as 'on' | 'off' | 'silent' | 'deaf' | 'gateway', refuses: false }
  const sent: Sent[] = []
  const answer = vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    if (state.mode === 'off') throw new TypeError('refused')
    if (state.mode === 'gateway') return new Response('', { status: 502 })
    if (state.mode === 'silent')
      return new Promise<Response>((_resolve, reject) =>
        init.signal?.addEventListener('abort', () => reject(new TypeError('late'))),
      )
    if (method !== 'GET') {
      const headers = new Headers(init.headers)
      sent.push({
        path: input,
        method,
        once: headers.get('x-atlas-once'),
        body: (init.body as string | null | undefined) ?? null,
      })
      // It arrived, but the answer never got back; then nothing answers.
      if (state.mode === 'deaf') {
        state.mode = 'off'
        throw new TypeError('lost')
      }
      if (state.refuses) return new Response('{"detail":"no"}', { status: 400 })
      return new Response('{}', { status: 200 })
    }
    return new Response(input === VIEW ? JSON.stringify(habitsDay()) : '{}', { status: 200 })
  })
  vi.stubGlobal('fetch', answer)
  return { state, sent, answer }
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('caches', fakeCaches())
  resetLink()
})

afterEach(() => {
  resetLink()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Reads the day once, and lets the copy be saved. */
async function dayRead() {
  await getHabitsDay(DAY)
  await vi.waitFor(() => expect(localStorage.getItem('atlas-in-touch')).not.toBeNull())
}

const waiting = () => JSON.parse(localStorage.getItem('atlas-waiting') ?? '{"waiting":[]}')

describe('reading without the computer', () => {
  it('gives the saved answer when the computer is off', async () => {
    const { state } = computer()
    await dayRead()
    state.mode = 'off'
    expect((await getHabitsDay(DAY)).rows[0].streak.count).toBe(3)
    expect(isOffline()).toBe(true)
  })

  it('gives it when Tailscale answers for a computer that is off', async () => {
    const { state } = computer()
    await dayRead()
    state.mode = 'gateway'
    expect((await getHabitsDay(DAY)).total).toBe(1)
  })

  it('does not wait for ever on a computer that says nothing', async () => {
    const { state } = computer()
    await dayRead()
    vi.useFakeTimers()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const control = new AbortController()
      setTimeout(() => control.abort(), ms)
      return control.signal
    })
    state.mode = 'silent'
    const read = getHabitsDay(DAY)
    await vi.advanceTimersByTimeAsync(6000)
    expect((await read).total).toBe(1)
  })

  it('says so for something never saved', async () => {
    const { state } = computer()
    state.mode = 'off'
    await expect(getHabitsDay(DAY)).rejects.toThrow(ApiError)
  })

  it('never keeps keys on the device', async () => {
    await save('/phone', '{"keys":[]}')
    expect(await (await caches.open('x')).match('/phone')).toBeUndefined()
    expect(await caches.keys()).toEqual(['x'])
  })

  it('opens on today, or the last day the computer was seen', async () => {
    const on = (day: string) =>
      localStorage.setItem('atlas-in-touch', new Date(`${day}T12:00:00`).toISOString())
    await save('/views/home?as_of=2026-12-25', '{}')
    await save('/views/home?as_of=2026-12-26', '{}')
    await save('/views/home?as_of=2026-12-28', '{}')
    on('2026-12-27')
    // Saved the day before, so the next morning opens on its own day.
    expect(await lastSavedDay('2026-12-28')).toBe('2026-12-28')
    // Days later it goes back to the last one really seen.
    expect(await lastSavedDay('2026-12-31')).toBe('2026-12-26')
    expect(await lastSavedDay('2026-12-01')).toBeNull()
  })
})

describe('changes made without the computer', () => {
  it('shows a tick at once, leaves the streak alone, and sends it when it answers', async () => {
    const { state, sent } = computer()
    await dayRead()
    state.mode = 'off'
    await setHabitDay('morning-run', DAY, 'done')
    const day = await getHabitsDay(DAY)
    expect(day.rows[0].result.status).toBe('done')
    expect(day.done).toBe(1)
    expect(day.rows[0].streak.count).toBe(3)
    expect(waiting().waiting[0].label).toBe('Run at dawn: done, Sun 27 Dec')
    expect(sent).toEqual([])

    state.mode = 'on'
    await reachable()
    await vi.waitFor(() => expect(waiting().waiting).toEqual([]))
    expect(sent.map(({ path, method }) => [method, path])).toEqual([
      ['PUT', `/habits/morning-run/days/${DAY}`],
    ])
  })

  it('keeps only the last answer for a habit day, and every task in order', async () => {
    const { state, sent } = computer()
    state.mode = 'off'
    await setHabitDay('morning-run', DAY, 'done')
    await addToInbox('One')
    await addToInbox('Two')
    await clearHabitDay('morning-run', DAY)
    state.mode = 'on'
    await reachable()
    await vi.waitFor(() => expect(waiting().waiting).toEqual([]))
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ['POST', '{"title":"One"}'],
      ['POST', '{"title":"Two"}'],
      ['DELETE', null],
    ])
  })

  it('sends a task again under the same name when its answer was lost', async () => {
    const { state, sent } = computer()
    state.mode = 'deaf'
    await addToInbox('Call the dentist')
    expect(waiting().waiting).toHaveLength(1)
    state.mode = 'on'
    await reachable()
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[0].once).toBe(sent[1].once)
    expect(sent[0].once).not.toBeNull()
  })

  it('sets aside what the server refuses, and goes on with the rest', async () => {
    const { state } = computer()
    state.mode = 'off'
    await addToInbox('One')
    state.mode = 'on'
    state.refuses = true
    await reachable()
    await vi.waitFor(() => expect(waiting().waiting).toEqual([]))
    expect(waiting().refused).toEqual(['Task: One'])
  })

  it('still reports a refusal while online', async () => {
    const { state } = computer()
    state.refuses = true
    await expect(addToInbox('One')).rejects.toThrow('no')
    expect(waiting().waiting).toEqual([])
  })
})
