import { useEffect, useState, useSyncExternalStore } from 'react'

import { readStored, writeStored } from '@/lib/devicePreference'
import { todayIso } from '@/lib/utils'

/**
 * Atlas without the computer it runs on. Every answer read from the server is also saved on this
 * device, and a read that can't reach the server gets the saved one (`readSaved`). What you do
 * meanwhile is kept in `lib/waiting.ts`; the app's own files are kept by the service worker
 * (`src/service-worker.js`).
 *
 * Saving needs the browser's `caches`, which only a secure address has (localhost, or https as
 * Tailscale gives). Without it everything here steps aside and a failed read is an error.
 *
 * Another build may have other shapes, so its answers are not used.
 */
const SAVED = `atlas-saved-${__BUILD_ID__}`
/** Answers kept, newest last: about a week of days and pages. */
const MOST_SAVED = 200
/** On an answer that came from this device. */
export const SAVED_MARK = 'x-atlas-saved'

/** How long a read waits before asking whether the computer is there at all. A sleeping computer
 * does not refuse, it says nothing. */
export const LATE_MS = 2500
const PROBE_MS = 2500
/** How often to look again while it is away. */
const RETRY_MS = 15_000

/** Sent to `window` when the computer answers again and what waited has been sent. */
export const BACK_EVENT = 'atlas:back'

/** Answers that must not stay on the device, or are no use there: keys, exports, Google's side. */
const NOT_SAVED = /^\/(phone|export|import|calendars)\b/

export function canSave(): boolean {
  return typeof caches !== 'undefined'
}

let offline = false
const listeners = new Set<() => void>()

function setOffline(next: boolean): void {
  if (next === offline) return
  offline = next
  for (const listener of listeners) listener()
}

export function isOffline(): boolean {
  return offline
}

/** Whether the computer is away. */
export function useOffline(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, isOffline)
}

const IN_TOUCH = 'atlas-in-touch'

/** When the computer last answered a read, as an ISO moment. */
export function lastInTouch(): string | null {
  return readStored(IN_TOUCH)
}

let onBack: () => Promise<void> = async () => undefined
/** What to do before anyone is told the computer is back: send what waited. */
export function whenBack(run: () => Promise<void>): void {
  onBack = run
}

let timer: ReturnType<typeof setTimeout> | null = null

function lookAgainLater(): void {
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    // A hidden app looks when it is opened again (`watchLink`).
    if (offline && document.visibilityState === 'visible') void reachable()
  }, RETRY_MS)
}

async function answered(): Promise<void> {
  if (!offline) return
  setOffline(false)
  await onBack()
  // Silent again while sending: the next answer says it.
  if (!offline) window.dispatchEvent(new Event(BACK_EVENT))
}

let probe: Promise<boolean> | null = null

/** Asks the computer for a small file; `false` when it stays silent. Several askers share one. */
export function reachable(): Promise<boolean> {
  probe ??= fetch('/favicon.svg', { cache: 'no-store', signal: AbortSignal.timeout(PROBE_MS) })
    .then((response) => response.ok)
    .catch(() => false)
    .then((there) => {
      probe = null
      if (there) void answered()
      else {
        setOffline(true)
        lookAgainLater()
      }
      return there
    })
  return probe
}

/**
 * Asks at once whether the computer is there, so an app opened without it does not wait long, and
 * looks again as soon as the app is opened again or the phone gets a network.
 */
export function watchLink(): () => void {
  if (!canSave()) return () => undefined
  void reachable().then((there) => {
    if (there) void onBack()
  })
  const look = () => {
    if (offline && document.visibilityState === 'visible') void reachable()
  }
  document.addEventListener('visibilitychange', look)
  window.addEventListener('online', look)
  return () => {
    document.removeEventListener('visibilitychange', look)
    window.removeEventListener('online', look)
  }
}

/** Whatever stands between the phone and Atlas (Tailscale) answers for it with one of these. */
export function isGateway(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

async function saved(path: string): Promise<Response | null> {
  try {
    const found = await (await caches.open(SAVED)).match(path)
    if (found === undefined) return null
    return found
  } catch {
    return null
  }
}

let writes = 0

/** Saves an answer under its address. Never throws: a full device only means nothing is saved. */
export async function save(path: string, text: string): Promise<void> {
  if (!canSave() || NOT_SAVED.test(path)) return
  try {
    const cache = await caches.open(SAVED)
    const headers = { 'content-type': 'application/json', [SAVED_MARK]: 'yes' }
    // Deleted first, so the list stays in the order things were last saved.
    await cache.delete(path)
    await cache.put(path, new Response(text, { headers }))
    writeStored(IN_TOUCH, new Date().toISOString())
    writes += 1
    if (writes % 40 !== 1) return
    for (const name of await caches.keys())
      if (name.startsWith('atlas-saved-') && name !== SAVED) await caches.delete(name)
    const all = await cache.keys()
    await Promise.all(
      all.slice(0, Math.max(0, all.length - MOST_SAVED)).map((old) => cache.delete(old)),
    )
  } catch {
    // Not saved.
  }
}

/**
 * A read that falls back on the saved answer. While the computer is known to be away the saved one
 * comes at once. A read that is late is given up only if the computer does not answer the probe
 * either, so a slow answer is still waited for.
 */
export async function readSaved(path: string, ask: () => Promise<Response>): Promise<Response> {
  if (!canSave()) return ask()
  if (offline) {
    const kept = await saved(path)
    if (kept !== null) return kept
  }
  const asked = ask()
  // Given up on below when the computer is away; its failure is then nobody's to handle.
  asked.catch(() => undefined)
  try {
    const first = await Promise.race([
      asked,
      new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), LATE_MS)),
    ])
    if (first === 'late') {
      if (await reachable()) return await asked
      const kept = await saved(path)
      if (kept !== null) return kept
      throw new TypeError('no answer')
    }
    if (!isGateway(first.status)) {
      void answered()
      return first
    }
    if (await reachable()) return first
    return (await saved(path)) ?? first
  } catch (failed) {
    if (!offline) await reachable()
    const kept = offline ? await saved(path) : null
    if (kept !== null) return kept
    throw failed
  }
}

const HOME = /^\/views\/home\?as_of=(\d{4}-\d{2}-\d{2})$/

/**
 * The day to open on without the computer: today when its Home is saved here (it is saved the day
 * before too, `saveForOffline`), else the last day the computer was seen. Null when there is none.
 */
export async function lastSavedDay(today: string): Promise<string | null> {
  if (!canSave()) return null
  try {
    const all = await (await caches.open(SAVED)).keys()
    const days = all.flatMap((request) => {
      const { pathname, search } = new URL(request.url)
      return HOME.exec(pathname + search)?.[1] ?? []
    })
    if (days.includes(today)) return today
    const seen = lastInTouch()
    const last = seen === null ? today : todayIso(new Date(seen))
    return (
      days
        .filter((day) => day < today && day <= last)
        .sort()
        .at(-1) ?? null
    )
  } catch {
    return null
  }
}

/** The day to open on: today, or without the computer the last one saved here. */
export function useShownDay(today: string): string {
  const away = useOffline()
  const [kept, setKept] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    if (!away) setKept(null)
    else
      void lastSavedDay(today).then((day) => {
        if (!cancelled) setKept(day)
      })
    return () => {
      cancelled = true
    }
  }, [away, today])
  return (away ? kept : null) ?? today
}

/** Keeps the app's own files on the device, so it opens without the computer. */
export function keepAppFiles(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/service-worker.js').catch(() => undefined)
}

/** For tests: as if the app had just been opened. */
export function resetLink(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  probe = null
  writes = 0
  setOffline(false)
}
