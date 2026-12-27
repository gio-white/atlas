import { useSyncExternalStore } from 'react'

import type { HabitDayResult, HabitDetail, HabitsDay, HabitsSpanView, HomeAnswer } from '@/lib/api'
import { readStored, writeStored } from '@/lib/devicePreference'
import { paintedResult } from '@/lib/habitMatrix'
import { canSave, isGateway, isOffline, reachable, whenBack } from '@/lib/offline'

/**
 * What you did while the computer was away, kept on this device in the order you did it and sent
 * when it answers. Only things that can't clash with anything there: a habit's day, its note, a
 * task for the Inbox, and a typed capture. The rest says it couldn't be saved, as before.
 */
const KEY = 'atlas-waiting'
const CHANGED = 'atlas:waiting-changed'
const SEND_MS = 8000

/** A habit's day as you left it: null is your answer taken back. */
type HabitAnswer = { slug: string; day: string; result: 'done' | 'not_done' | null }

export type Waiting = {
  /** Sent along, so the server does a thing once even if its answer got lost the first time. */
  id: string
  path: string
  method: 'PUT' | 'POST' | 'DELETE'
  body: string | null
  /** What it is, in words. */
  label: string
  habit?: HabitAnswer
  note?: { slug: string; day: string; text: string }
}

type State = { waiting: Waiting[]; refused: string[] }
const EMPTY: State = { waiting: [], refused: [] }

let last: { stored: string | null; state: State } | null = null

function read(): State {
  const stored = readStored(KEY)
  if (last === null || last.stored !== stored) {
    let state = EMPTY
    try {
      state = { ...EMPTY, ...(JSON.parse(stored ?? 'null') as State | null) }
    } catch {
      // Not readable: nothing waits.
    }
    last = { stored, state }
  }
  return last.state
}

function write(state: State): void {
  writeStored(KEY, JSON.stringify(state))
  window.dispatchEvent(new Event(CHANGED))
}

/** What waits to be sent, and what the server would not take. */
export function useWaitingToSend(): State {
  return useSyncExternalStore((listener) => {
    window.addEventListener(CHANGED, listener)
    window.addEventListener('storage', listener)
    return () => {
      window.removeEventListener(CHANGED, listener)
      window.removeEventListener('storage', listener)
    }
  }, read)
}

export function dismissRefused(): void {
  write({ ...read(), refused: [] })
}

/** A second answer for the same habit day, or the same note, takes the place of the first. */
function keep(item: Waiting): void {
  const { waiting, refused } = read()
  const same = (other: Waiting) => item.method !== 'POST' && other.path === item.path
  write({ waiting: [...waiting.filter((other) => !same(other)), item], refused })
  if (!read().waiting.some((other) => other.id === item.id))
    throw new Error('This device has no room to keep it.')
}

function post(item: Waiting): Promise<Response> {
  const headers: Record<string, string> = { 'x-atlas-once': item.id }
  if (item.body !== null) headers['content-type'] = 'application/json'
  return fetch(item.path, {
    method: item.method,
    body: item.body,
    headers,
    signal: AbortSignal.timeout(SEND_MS),
  })
}

let sending: Promise<void> | null = null

/** Sends what waits, oldest first, and stops as soon as the computer is silent again. */
export function sendWaiting(): Promise<void> {
  sending ??= sendAll().finally(() => {
    sending = null
  })
  return sending
}

async function sendAll(): Promise<void> {
  for (let item = read().waiting[0]; item !== undefined; item = read().waiting[0]) {
    let response: Response
    try {
      response = await post(item)
    } catch {
      void reachable()
      return
    }
    if (isGateway(response.status)) {
      void reachable()
      return
    }
    const { id, label } = item
    const { waiting, refused } = read()
    write({
      waiting: waiting.filter((other) => other.id !== id),
      refused: response.ok ? refused : [...refused, label],
    })
    if (read().waiting.some((other) => other.id === id)) return
  }
}

whenBack(sendWaiting)

function newId(): string {
  return crypto.randomUUID()
}

/**
 * Sends one thing now, or keeps it for later when the computer is away, giving `standIn` in place
 * of its answer. `answer` reads the server's reply and throws for one it refused.
 */
export async function sendOrKeep<T>(
  what: Omit<Waiting, 'id'>,
  standIn: T,
  answer: (response: Response) => Promise<T>,
  ask: () => Promise<Response>,
): Promise<T> {
  if (!canSave()) return answer(await ask())
  const item: Waiting = { ...what, id: newId() }
  if (isOffline() || read().waiting.length > 0) {
    keep(item)
    // Behind the others, so an older answer can't undo a newer one.
    if (!isOffline()) await sendWaiting()
    return standIn
  }
  let response: Response | null = null
  try {
    response = await post(item)
  } catch {
    // No answer: decided below.
  }
  if (response !== null && !isGateway(response.status)) return answer(response)
  if (await reachable()) return answer(response ?? (await post(item)))
  keep(item)
  return standIn
}

function dayAsLeft(
  slug: string,
  result: HabitDayResult,
  today: string,
  frequency: Parameters<typeof paintedResult>[3],
  waiting: Waiting[],
): HabitDayResult {
  const mine = waiting.find(({ habit }) => habit?.slug === slug && habit.day === result.day)?.habit
  if (mine === undefined) return result
  if (mine.result === 'not_done') return { ...result, status: 'not_done', reason: 'set_by_you' }
  return paintedResult(result, mine.result === 'done' ? 'tick' : 'clear', today, frequency)
}

function span(view: HabitsSpanView, waiting: Waiting[]): HabitsSpanView {
  return {
    ...view,
    rows: view.rows.map((row) => ({
      ...row,
      days: row.days.map((result) =>
        dayAsLeft(row.habit.slug, result, view.as_of, row.habit.rule.frequency, waiting),
      ),
    })),
  }
}

function dayView(view: HabitsDay, waiting: Waiting[]): HabitsDay {
  const rows = view.rows.map((row) => ({
    ...row,
    result: dayAsLeft(row.habit.slug, row.result, view.day, row.habit.rule.frequency, waiting),
  }))
  return { ...view, rows, done: rows.filter(({ result }) => result.status === 'done').length }
}

function detail(view: HabitDetail, waiting: Waiting[]): HabitDetail {
  const { slug, rule } = view.habit
  const notes = new Map(view.notes.map((note) => [note.day, note]))
  for (const { note } of waiting) {
    if (note?.slug !== slug) continue
    if (note.text.trim() === '') notes.delete(note.day)
    else notes.set(note.day, { day: note.day, text: note.text.trim(), updated_at: '' })
  }
  return {
    ...view,
    recent: view.recent.map((result) =>
      dayAsLeft(slug, result, view.as_of, rule.frequency, waiting),
    ),
    notes: [...notes.values()].sort((a, b) => a.day.localeCompare(b.day)),
  }
}

const names = new Map<string, string>()

/** A habit's name, known from the pages read so far: what waits is listed by name. */
export function habitName(slug: string): string {
  return names.get(slug) ?? 'Habit'
}

function learnNames(habits: { slug: string; name: string }[]): void {
  for (const { slug, name } of habits) names.set(slug, name)
}

/**
 * An answer with the habit days and notes that still wait shown as you left them, so a tick made
 * without the computer is still there when you come back to the page. Streaks and targets stay as
 * the server last gave them: only it works those out.
 */
export function asYouLeftIt<T>(path: string, answer: T): T {
  const { waiting } = read()
  const view = path.split('?')[0]
  if (view === '/views/home') {
    const home = answer as HomeAnswer
    learnNames(home.habits)
    if (waiting.length === 0) return answer
    return {
      ...home,
      habits_day: dayView(home.habits_day, waiting),
      habits_week: span(home.habits_week, waiting),
    } as T
  }
  if (view === '/views/habits/week' || view === '/views/habits/month') {
    const habits = answer as HabitsSpanView
    learnNames(habits.rows.map(({ habit }) => habit))
    return waiting.length === 0 ? answer : (span(habits, waiting) as T)
  }
  if (view === '/views/habits/day') {
    const day = answer as HabitsDay
    learnNames(day.rows.map(({ habit }) => habit))
    return waiting.length === 0 ? answer : (dayView(day, waiting) as T)
  }
  if (view.startsWith('/views/habit/')) {
    const habit = answer as HabitDetail
    learnNames([habit.habit])
    return waiting.length === 0 ? answer : (detail(habit, waiting) as T)
  }
  return answer
}
