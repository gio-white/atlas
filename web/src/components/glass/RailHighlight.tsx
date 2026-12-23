import { motion, type Transition } from 'motion/react'

import { cn } from '@/lib/utils'

const GLIDE: Transition = { type: 'spring', stiffness: 420, damping: 34 }

/**
 * The soft highlight of a glass rail (the focus tools, the dock): it glides from tile to tile as
 * every tile that has it renders one with the same `layoutId`. Its tile must be positioned and
 * rounded; the highlight fills it. With reduced motion it jumps instead.
 */
export function RailHighlight({ layoutId, className }: { layoutId: string; className?: string }) {
  return (
    <motion.span
      aria-hidden
      data-testid={layoutId}
      layoutId={layoutId}
      transition={GLIDE}
      className={cn('absolute inset-0 rounded-[inherit] bg-[var(--glass-fill-active)]', className)}
    />
  )
}
