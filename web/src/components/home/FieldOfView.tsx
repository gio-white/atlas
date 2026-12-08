import { type ReactNode, useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/** Where the field of view applies: wide screens (lg), where Home has its three columns. */
export const FIELD_OF_VIEW_QUERY = '(min-width: 64rem)'
/** With less motion asked for, the panels don't turn as you scroll: tilted, then flat. */
export const LESS_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** How far you scroll, at least and at most, for the side panels to turn flat. */
const MIN_RANGE = 240
const MAX_RANGE = 640
/** The flat grid settles this far below the top of the screen, under the compact clock bar. */
const SETTLE_TOP = 120

/**
 * How tilted the side panels are, from 1 (at the top of Home) to 0 (flat), for a page scrolled
 * `scrollY` pixels when the field's top sits `fieldTop` pixels down the page. The panels are
 * flat by the time the field reaches `SETTLE_TOP`, and ease in and out on the way. With
 * `lessMotion` they don't turn: tilted until halfway, then flat.
 */
export function tiltFor(scrollY: number, fieldTop: number, lessMotion = false): number {
  const range = Math.min(MAX_RANGE, Math.max(MIN_RANGE, fieldTop - SETTLE_TOP))
  const t = Math.min(1, Math.max(0, scrollY / range))
  if (lessMotion) return t < 0.5 ? 1 : 0
  return 1 - t * t * (3 - 2 * t)
}

/**
 * Home's first cards as a field of view: on a wide screen, at the top of Home, the left and
 * right columns turn inward around the centre one like the screens of a cockpit. As you scroll
 * down they turn flat into the ordinary dashboard grid. It writes one number, `--fov`, on scroll
 * (at most once a frame) and the panels follow it in CSS with transforms only (`.fov-*` in
 * `index.css`). Phones get the flat grid. If you ask for less motion the panels are tilted at
 * the top and flat further down, with no turning in between.
 */
export function FieldOfView({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current
    if (element === null || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(FIELD_OF_VIEW_QUERY)
    const less = window.matchMedia(LESS_MOTION_QUERY)
    let frame = 0
    let fieldTop = 0

    const paint = () => {
      frame = 0
      element.style.setProperty('--fov', tiltFor(window.scrollY, fieldTop, less.matches).toFixed(4))
    }
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(paint)
    }
    const measure = () => {
      // The panels' transforms don't move the field's own box, so its top is stable.
      fieldTop = element.getBoundingClientRect().top + window.scrollY
      schedule()
    }
    const stop = () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', measure)
      if (frame !== 0) window.cancelAnimationFrame(frame)
      frame = 0
      element.removeAttribute('data-fov')
      element.style.removeProperty('--fov')
    }
    const apply = () => {
      stop()
      if (!query.matches) return
      element.setAttribute('data-fov', '')
      window.addEventListener('scroll', schedule, { passive: true })
      window.addEventListener('resize', measure)
      measure()
    }

    apply()
    query.addEventListener('change', apply)
    less.addEventListener('change', apply)
    return () => {
      query.removeEventListener('change', apply)
      less.removeEventListener('change', apply)
      stop()
    }
  }, [])

  return (
    <div ref={ref} className={cn('fov', className)}>
      {children}
    </div>
  )
}
