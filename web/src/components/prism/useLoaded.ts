import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '@/lib/api'
import { useReturn } from '@/lib/useReturn'
import { useRememberedView } from '@/lib/viewCache'

/** What went wrong, in words you can read. */
export function errorText(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : 'Something went wrong. Try again.'
}

/**
 * A page's answer: the remembered one at once, a fresh one behind it, and again when you come back
 * to the app. A read that fails keeps what is shown; only the newest read counts.
 */
export function useLoaded<T>(
  key: string,
  load: () => Promise<T>,
): { view: T | null; error: string | null; reload: () => Promise<void> } {
  const [view, setView] = useRememberedView<T>(key)
  const [error, setError] = useState<string | null>(null)
  const turn = useRef(0)
  const latest = useRef(load)
  latest.current = load
  const reload = useCallback(async () => {
    turn.current += 1
    const mine = turn.current
    try {
      const next = await latest.current()
      if (mine !== turn.current) return
      setError(null)
      setView(next)
    } catch (caught) {
      if (mine === turn.current) setError(errorText(caught))
    }
  }, [setView])
  // `reload` is new for each key.
  useEffect(() => {
    void reload()
    return () => {
      turn.current += 1
    }
  }, [reload])
  useReturn(() => void reload())
  return { view, error, reload }
}
