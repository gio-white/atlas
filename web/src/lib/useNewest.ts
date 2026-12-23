import { useCallback, useRef } from 'react'

/**
 * Lets only the newest of several reads answer. Each read calls the function this returns when it
 * starts, and asks what it got back whether it is still the newest before using its answer, so a
 * slow read never puts back what a later one changed.
 */
export function useNewest(): () => () => boolean {
  const turn = useRef(0)
  return useCallback(() => {
    turn.current += 1
    const mine = turn.current
    return () => mine === turn.current
  }, [])
}
