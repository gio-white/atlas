import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { FADE, SPRING_PRESS } from '@/lib/motion'

/** A figure that rolls up (or down) to its new value, in tabular numerals. */
export function RollingNumber({ value, className }: { value: string; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <span className={className} style={{ display: 'inline-grid', overflow: 'hidden' }}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={value}
          className="tabular-nums [grid-area:1/1]"
          initial={reduce ? { opacity: 0 } : { y: '70%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { y: '-70%', opacity: 0 }}
          transition={reduce ? FADE : SPRING_PRESS}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
