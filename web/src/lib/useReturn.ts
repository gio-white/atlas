import { useEffect, useRef } from 'react'

/**
 * Calls `onReturn` when you come back to this tab: something may have changed elsewhere, on
 * another device or in another tab.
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
}
