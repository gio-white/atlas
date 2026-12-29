import { useEffect, useState } from 'react'

/** Tailwind's `lg`: room for Home's desktop arrangement. */
export const WIDE = '(min-width: 64rem)'
/** `xl`: room for four habits in a row there. */
export const EXTRA_WIDE = '(min-width: 80rem)'
/** Up to Tailwind's `lg`: a tablet, or smaller. */
export const TABLET = '(max-width: 63.99rem)'
/** Under Tailwind's `md`: a phone, which has an arrangement of its own (decision 0041). */
export const PHONE = '(max-width: 47.99rem)'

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

/** Whether to draw a page in its phone arrangement (`PHONE`). */
export function usePhone(): boolean {
  return useMediaQuery(PHONE)
}
