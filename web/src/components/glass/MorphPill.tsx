import { animate, motion, type Transition, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/** The glide of an active pill from one item to the next (shared-element morph). */
export const PILL_SPRING: Transition = { type: 'spring', stiffness: 380, damping: 28, mass: 0.9 }
/** How much the pill stretches along its path per px/ms of speed, and at most. */
const STRETCH_PER_SPEED = 0.09
const MAX_STRETCH = 0.18

/**
 * The raised, warm-lit glass pill behind the active item of a dock or segmented control. Every
 * active item renders one with the same `layoutId`, so when the selection changes it glides from
 * the old item to the new one like a drop of mercury. While it glides, its speed (read once per
 * frame from where it is) stretches it along the path and squeezes it a little across; when it
 * lands, the stretch springs back. With reduced motion (`MotionConfig reducedMotion="user"`) it
 * jumps instead. Its parent must be positioned and rounded; the pill fills it.
 */
export function MorphPill({ layoutId, className }: { layoutId: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const stretch = useMotionValue(1)
  const squeeze = useTransform(stretch, (value) => 1 - (value - 1) * 0.45)
  const frame = useRef(0)

  const track = () => {
    cancelAnimationFrame(frame.current)
    let lastX: number | null = null
    let lastT = 0
    const step = (now: number) => {
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      if (lastX !== null && now > lastT) {
        const speed = Math.abs(x - lastX) / (now - lastT)
        const target = 1 + Math.min(MAX_STRETCH, speed * STRETCH_PER_SPEED)
        // Follow the speed closely, smoothing frame-to-frame jitter.
        stretch.set(stretch.get() + (target - stretch.get()) * 0.6)
      }
      lastX = x
      lastT = now
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }
  const settle = () => {
    cancelAnimationFrame(frame.current)
    // Concentric settling: the stretch springs back to round, overshooting a touch.
    animate(stretch, 1, { type: 'spring', stiffness: 380, damping: 18, mass: 0.9 })
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return (
    <motion.span
      ref={ref}
      aria-hidden
      data-testid="morph-pill"
      layoutId={layoutId}
      transition={PILL_SPRING}
      onLayoutAnimationStart={track}
      onLayoutAnimationComplete={settle}
      className="absolute inset-0 rounded-[inherit]"
    >
      <motion.span
        className={cn('glass-pill absolute inset-0 rounded-[inherit]', className)}
        style={{ scaleX: stretch, scaleY: squeeze }}
      />
    </motion.span>
  )
}
