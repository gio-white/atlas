import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '@/lib/api'
import { viewKey } from '@/lib/pageViews'
import { useRememberedView } from '@/lib/viewCache'

export function errorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError && caught.status === 0) return caught.message
  return fallback
}

/**
 * Load a quest read model and reload it after any change. `reload` keeps the current data on
 * screen while it refetches, so edits do not flash the loading skeleton. The last answer is
 * remembered under `cacheKey` (such as `goal:7`), so coming back to the page shows it at once.
 */
export function useQuestView<T>(load: () => Promise<T>, fallbackError: string, cacheKey: string) {
  const [data, setData] = useRememberedView<T>(viewKey.quest(cacheKey))
  const [error, setError] = useState<string | null>(null)
  const loadRef = useRef(load)
  loadRef.current = load
  const generation = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++generation.current
    try {
      const next = await loadRef.current()
      if (mine === generation.current) {
        setData(next)
        setError(null)
      }
    } catch (caught) {
      if (mine === generation.current) {
        setError(
          caught instanceof ApiError && caught.status === 404
            ? 'This item no longer exists.'
            : errorMessage(caught, fallbackError),
        )
      }
    }
  }, [fallbackError, setData])

  return { data, error, reload, setData }
}

/** Run `reload` once on mount and again whenever `key` changes (a route id). */
export function useLoadOnKey(reload: () => Promise<void>, key: unknown) {
  useEffect(() => {
    void key
    void reload()
  }, [reload, key])
}
