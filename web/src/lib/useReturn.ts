import { useEffect, useRef } from 'react'

import { BACK_EVENT } from '@/lib/offline'

/** Calls `run` when the computer answers again after being away and what waited has been sent. */
export function useBack(run: () => void): void {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    const onBack = () => latest.current()
    window.addEventListener(BACK_EVENT, onBack)
    return () => window.removeEventListener(BACK_EVENT, onBack)
  }, [])
}

/**
 * Calls `onReturn` when you come back to this tab: something may have changed elsewhere, on
 * another device or in another tab. Also when the computer answers again (`useBack`).
 */
export function useReturn(onReturn: () => void): void {
  const latest = useRef(onReturn)
  latest.current = onReturn
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === 'visible') latest.current()
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  useBack(onReturn)
}
