import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * Changing page shifts a pane of glass: the new page fades in while rising 8px into place and
 * coming into focus from a slight blur, as the old one fades out where it was (`popLayout`, so
 * the two cross over without the new one waiting). With reduced motion it is a plain cross-fade.
 * Once in place the page keeps no transform or filter, so fixed backgrounds and glass inside it
 * behave as usual.
 */
export function PageTransition({
  id,
  className,
  children,
}: {
  /** Changes when the page changes (the path). */
  id: string
  className?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion() === true
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={id}
        className={className}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, filter: 'blur(6px)' }}
        animate={
          reduced
            ? { opacity: 1 }
            : { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }
        }
        exit={{ opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } }}
        transition={{ duration: reduced ? 0.2 : 0.34, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
