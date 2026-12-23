import { useCallback, useRef, useState } from 'react'

/**
 * The last answer of each read view seen in this tab, by key (a view name plus its date and
 * options, such as `sleep:2026-12-16:7`). A page opens on its remembered answer and refreshes
 * it in the background, so going back to a page or flipping a toggle shows content at once
 * instead of the loading skeleton. Nothing is stored beyond the tab, and the server stays the
 * source of truth: every remembered answer is replaced as soon as the fresh one arrives.
 */
const MAX_VIEWS = 64
const views = new Map<string, unknown>()

export function peekView<T>(key: string): T | null {
  return views.has(key) ? (views.get(key) as T) : null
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

/** Forget every remembered answer (tests, and after an import replaces the data). */
export function forgetViews(): void {
  views.clear()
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
