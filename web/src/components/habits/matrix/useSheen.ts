import { type PointerEvent, useCallback } from 'react'

/**
 * A pointer-tracked specular highlight: sets `--sx` / `--sy` on the element as the pointer (or
 * finger) moves over it, which `.hm-sheen` and `.hm-spotlight` use to place their light.
 */
export function useSheen<T extends HTMLElement>() {
  return useCallback((event: PointerEvent<T>) => {
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--sx', `${event.clientX - box.left}px`)
    event.currentTarget.style.setProperty('--sy', `${event.clientY - box.top}px`)
  }, [])
}
