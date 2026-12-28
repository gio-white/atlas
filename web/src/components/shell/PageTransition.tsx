import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

const EASE = [0.22, 1, 0.36, 1] as const

const LEAVE = {
  leave: (atOnce: boolean) => ({
    opacity: 0,
    transition: { duration: atOnce ? 0 : 0.12, ease: 'easeOut' as const },
  }),
}

/**
 * Changing page shifts a pane of glass: the new page fades in while rising 8px into place, as the
 * old one fades out where it was (`popLayout`, so
 * the two cross over without the new one waiting). With reduced motion it is a plain cross-fade.
 * It never blurs: blurring a whole page anew for every frame made the change stutter.
 * Once in place the page keeps no transform, so fixed backgrounds and glass inside it
 * behave as usual.
 */
export function PageTransition({
  id,
  className,
  leaveAtOnce = false,
  children,
}: {
  /** Changes when the page changes (the path). */
  id: string
  className?: string
  /** The old page goes without fading (it was scrolled, and the window is back at the top). */
  leaveAtOnce?: boolean
  children: ReactNode
}) {
  const reduced = useReducedMotion() === true
  return (
    <AnimatePresence mode="popLayout" initial={false} custom={leaveAtOnce}>
      <motion.div
        key={id}
        className={className}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
        variants={LEAVE}
        exit="leave"
        // The old page is mostly gone before the new one shows, so their words hardly overlap.
        transition={{ delay: leaveAtOnce ? 0 : 0.05, duration: reduced ? 0.2 : 0.26, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
