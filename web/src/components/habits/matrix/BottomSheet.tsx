import * as DialogPrimitive from '@radix-ui/react-dialog'
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

import { FADE, SPRING_SOFT } from '@/lib/motion'

/**
 * A Liquid Glass bottom sheet for phones: slides up over a dimmed page, and a swipe down from
 * its handle (or a tap outside, or Esc) closes it. Under reduced motion it fades instead.
 */
export function BottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const reduce = useReducedMotion()
  const drag = useDragControls()
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={reduce ? FADE : { duration: 0.25 }}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount aria-describedby={undefined}>
              <motion.div
                className="hm-glass fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-[28px] pb-[env(safe-area-inset-bottom)] outline-none"
                initial={reduce ? { opacity: 0 } : { y: '100%' }}
                animate={reduce ? { opacity: 1 } : { y: 0 }}
                exit={reduce ? { opacity: 0 } : { y: '100%' }}
                transition={reduce ? FADE : SPRING_SOFT}
                drag={reduce ? false : 'y'}
                dragControls={drag}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.6 }}
                onDragEnd={(_, info) => {
                  if (info.offset.y > 120 || info.velocity.y > 600) onClose()
                }}
              >
                <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
                {/* The grab handle: swipe down from here to close. */}
                <div
                  aria-hidden
                  className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center"
                  onPointerDown={(event) => drag.start(event)}
                >
                  <span className="h-1.5 w-10 rounded-full bg-ink/25" />
                </div>
                <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}
