import { useEffect, useState } from 'react'

/** Tailwind's `lg`: room for Home's desktop arrangement. */
export const WIDE = '(min-width: 64rem)'
/** `xl`: room for four habits in a row there. */
export const EXTRA_WIDE = '(min-width: 80rem)'

/** Whether a media query matches now, following changes. False where `matchMedia` is missing
 * (tests, old browsers). */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => readMatch(query))
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

function readMatch(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(query).matches
}
