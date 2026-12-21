import { useEffect } from 'react'

/**
 * Pointer-tracking specular light on glass: wherever the pointer (or a finger) is over a `.glass`
 * surface, that surface gets `--spec-x` / `--spec-y` (the point, in px from its top left) and
 * `--spec: 1`, which `index.css` turns into a soft highlight in the glass and a brighter stretch
 * of its rim. Leaving fades it out (`--spec` is a registered property, so it transitions). One
 * listener for the whole app, at most one update per frame, and only the innermost glass under
 * the pointer lights up.
 */
export function useSpecularLight(): void {
  useEffect(() => {
    let lit: HTMLElement | null = null
    let frame = 0
    let pending: PointerEvent | null = null

    const light = (next: HTMLElement | null) => {
      if (next === lit) return
      lit?.style.setProperty('--spec', '0')
      lit = next
      lit?.style.setProperty('--spec', '1')
    }
    const apply = () => {
      frame = 0
      const event = pending
      if (event === null) return
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>('.glass') : null
      light(target)
      if (lit === null) return
      const rect = lit.getBoundingClientRect()
      lit.style.setProperty('--spec-x', `${(event.clientX - rect.left).toFixed(1)}px`)
      lit.style.setProperty('--spec-y', `${(event.clientY - rect.top).toFixed(1)}px`)
    }
    const onMove = (event: PointerEvent) => {
      pending = event
      if (frame === 0) frame = requestAnimationFrame(apply)
    }
    const onEnd = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') light(null)
    }
    const onLeave = () => light(null)

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onMove, { passive: true })
    window.addEventListener('pointerup', onEnd, { passive: true })
    window.addEventListener('pointercancel', onEnd, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      light(null)
    }
  }, [])
}
