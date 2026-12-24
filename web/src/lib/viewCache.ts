import { useCallback, useRef, useState } from 'react'
import { forgetStored, readStored, writeStored } from './devicePreference'

/**
 * The last answer of each read view seen in this tab, by key (a view name plus its date and
 * options, such as `sleep:2026-12-16:7`). A page opens on its remembered answer and refreshes
 * it in the background, so going back to a page or flipping a toggle shows content at once
 * instead of the loading skeleton. The server stays the source of truth: every remembered answer
 * is replaced as soon as the fresh one arrives. One view, Home, is also kept on the device
 * (`keepOnDevice`), so opening the app starts from what it last showed; the rest go with the tab.
 */
const MAX_VIEWS = 64
const views = new Map<string, unknown>()

export function peekView<T>(key: string): T | null {
  if (views.has(key)) return views.get(key) as T
  const kept = readKept()
  return kept?.key === key ? (kept.value as T) : null
}

const KEPT_KEY = 'atlas-last-view'

type Kept = { build: string; key: string; value: unknown }

/** What the last visit kept, read once. An answer kept by another build is ignored: its shape may
 * have changed. */
let kept: Kept | null | undefined

function readKept(): Kept | null {
  if (kept !== undefined) return kept
  kept = null
  try {
    const stored = JSON.parse(readStored(KEPT_KEY) ?? 'null') as Kept | null
    if (stored?.build === __BUILD_ID__) kept = stored
  } catch {
    // Not readable: open without it.
  }
  return kept
}

/** Keep this answer for the next time the app opens, in place of the one kept before. Its key
 * holds the date, so yesterday's answer never opens today. */
export function keepOnDevice(key: string, value: unknown): void {
  writeStored(KEPT_KEY, JSON.stringify({ build: __BUILD_ID__, key, value } satisfies Kept))
}

export function keepView<T>(key: string, value: T): void {
  views.delete(key)
  views.set(key, value)
  while (views.size > MAX_VIEWS) {
    const oldest = views.keys().next().value
    if (oldest === undefined) break
    views.delete(oldest)
  }
}

/** Forget every remembered answer, on the device too (tests, and after an import). */
export function forgetViews(): void {
  views.clear()
  kept = null
  forgetStored(KEPT_KEY)
}

/**
 * `useState` for a page's loaded view, remembered under `key`. When `key` changes, the value is
 * the remembered answer for the new key or, when there is none yet, the last value shown (so a
 * toggle never drops back to the skeleton). Setting a non-null value remembers it. A late answer
 * for a key the page has left is remembered under that key and changes nothing on screen.
 */
type Next<T> = T | null | ((current: T | null) => T | null)

export function useRememberedView<T>(key: string): [T | null, (next: Next<T>) => void] {
  const [state, setState] = useState<{ key: string; value: T | null }>(() => ({
    key,
    value: peekView<T>(key),
  }))
  const value = state.key === key ? state.value : (peekView<T>(key) ?? state.value)
  // What the page shows now, readable by a setter called several times before the next render.
  const shown = useRef({ key, value })
  if (shown.current.key !== key) shown.current = { key, value }
  const set = useCallback(
    (next: Next<T>) => {
      const current = shown.current.key === key
      const base = current ? shown.current.value : peekView<T>(key)
      const resolved =
        typeof next === 'function' ? (next as (current: T | null) => T | null)(base) : next
      if (resolved !== null) keepView(key, resolved)
      if (!current) return
      shown.current = { key, value: resolved }
      setState(shown.current)
    },
    [key],
  )
  return [value, set]
}
