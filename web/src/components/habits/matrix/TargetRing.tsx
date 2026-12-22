import { Check } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import type { HabitSpan, HabitTarget } from '@/lib/api'
import { reachedTarget, ringPieces, ringShare, ringWords } from '@/lib/habitMatrix'
import { paceSentence } from '@/lib/habitsPage'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { cn } from '@/lib/utils'

import { RollingNumber } from './RollingNumber'

/** The gap between two pieces of the ring, in pixels along its line. */
const GAP = 3

/**
 * A row's target as a ring, measured against the habit's own target: one piece for each day it
 * asks for (a habit you do three times a week has three), filled as you do them, with "1/3" in
 * the middle and a tick once the target is met. When a tick meets the target the ring blooms
 * with a warm halo and `onReached` fires (the row adds its shimmer).
 */
export function TargetRing({
  target,
  span,
  size = 38,
  onReached,
  className,
}: {
  target: HabitTarget | null
  span: HabitSpan
  size?: number
  onReached?: () => void
  className?: string
}) {
  const reduce = useReducedMotion()
  const stroke = 3
  const radius = (size - stroke) / 2 - 1
  const circumference = 2 * Math.PI * radius
  const share = ringShare(target)
  const words = ringWords(target)
  const pieces = ringPieces(target)
  const [bloom, setBloom] = useState(0)
  const before = useRef(target)
  const reached = useRef(onReached)
  reached.current = onReached

  useEffect(() => {
    if (reachedTarget(before.current, target)) {
      setBloom((count) => count + 1)
      reached.current?.()
    }
    before.current = target
  }, [target])

  const sentence = target === null ? 'Nothing due' : paceSentence(target, span)
  return (
    <span
      className={cn('relative grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
      title={sentence}
    >
      <span className="sr-only">{sentence}</span>
      <AnimatePresence>
        {bloom > 0 && (
          <motion.span
            key={bloom}
            aria-hidden
            className="hm-halo pointer-events-none absolute -inset-4 rounded-full"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 0], scale: reduce ? 1 : [0.6, 1.25, 1.4] }}
            transition={reduce ? FADE : { duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => setBloom(0)}
          />
        )}
      </AnimatePresence>
      <svg aria-hidden="true" width={size} height={size} className="-rotate-90">
        {pieces !== null && pieces.length > 1 ? (
          pieces.map((filled, index) => {
            const piece = circumference / pieces.length
            // Round ends reach half the line's width past each end, so the gap allows for them.
            const drawn = Math.max(0.5, piece - GAP - stroke)
            return (
              <circle
                // biome-ignore lint/suspicious/noArrayIndexKey: pieces are positions
                key={index}
                className={cn('hm-ring-piece', filled && 'hm-ring-fill')}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={`${drawn} ${circumference - drawn}`}
                strokeDashoffset={-(piece * index + (GAP + stroke) / 2)}
              />
            )
          })
        ) : (
          <>
            <circle
              className="hm-ring-piece"
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={stroke}
            />
            <motion.circle
              className="hm-ring-fill"
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={false}
              animate={{
                strokeDashoffset: circumference * (1 - share),
                opacity: share > 0 ? 1 : 0,
              }}
              transition={reduce ? FADE : SPRING_SOFT}
            />
          </>
        )}
      </svg>
      <span aria-hidden className="absolute inset-0 flex items-center justify-center leading-none">
        {words === 'met' ? (
          <Check className="size-3.5 text-done" strokeWidth={3} />
        ) : (
          <RollingNumber value={words} className="text-2xs font-semibold text-ink" />
        )}
      </span>
    </span>
  )
}
