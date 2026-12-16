import { type ReactNode, useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/** Where the field of view applies: wide screens (xl), where Home has its four cards across. */
export const FIELD_OF_VIEW_QUERY = '(min-width: 80rem)'
/** With less motion asked for, the panels don't turn as you scroll: tilted, then flat. */
export const LESS_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** How far you scroll, at least and at most, for the side panels to turn flat. */
const MIN_RANGE = 320
const MAX_RANGE = 720
/** The grid is flat once its top is this far below the top of the screen, under the clock bar. */
const SETTLE_TOP = 72
/** How quickly the shown tilt catches up with the scroll, in ms: higher is softer. */
const FOLLOW_MS = 160

/**
 * How tilted the side panels are, from 1 (at the top of Home) to 0 (flat), for a page scrolled
 * `scrollY` pixels when the field's top sits `fieldTop` pixels down the page. The panels are
 * flat by the time the field reaches `SETTLE_TOP`, and ease in and out on the way (a smootherstep, gentle at both ends). With
 * `lessMotion` they don't turn: tilted until halfway, then flat.
 */
export function tiltFor(scrollY: number, fieldTop: number, lessMotion = false): number {
  const range = Math.min(MAX_RANGE, Math.max(MIN_RANGE, fieldTop - SETTLE_TOP))
  const t = Math.min(1, Math.max(0, scrollY / range))
  if (lessMotion) return t < 0.5 ? 1 : 0
  return 1 - t * t * t * (t * (6 * t - 15) + 10)
}

/**
 * The tilt shown on the next frame: `shown` moves toward `target` by a share that depends on the
 * frame's length, so a flick of the wheel turns the panels softly instead of in steps.
 */
export function followTilt(shown: number, target: number, elapsedMs: number): number {
  const next = shown + (target - shown) * (1 - Math.exp(-elapsedMs / FOLLOW_MS))
  return Math.abs(target - next) < 0.001 ? target : next
}

/**
 * Home's first cards as a field of view: on a wide screen, at the top of Home, the outer
 * two cards turn gently inward (8°) around the middle two like the screens of a cockpit. As you scroll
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
    let shown: number | null = null
    let last = 0

    // Each frame moves the shown tilt toward where the scroll says it should be, and keeps
    // going until it gets there. With less motion it jumps there instead.
    const paint = (now: number) => {
      frame = 0
      const target = tiltFor(window.scrollY, fieldTop, less.matches)
      const elapsed = last === 0 ? 16 : Math.min(64, now - last)
      shown = shown === null || less.matches ? target : followTilt(shown, target, elapsed)
      element.style.setProperty('--fov', shown.toFixed(4))
      if (shown !== target) {
        last = now
        frame = window.requestAnimationFrame(paint)
      } else {
        last = 0
      }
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
      shown = null
      last = 0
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
