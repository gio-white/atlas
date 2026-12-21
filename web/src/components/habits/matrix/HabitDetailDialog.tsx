import * as DialogPrimitive from '@radix-ui/react-dialog'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import type { HabitSpan, HabitSpanRow } from '@/lib/api'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { useMediaQuery } from '@/lib/useMediaQuery'

import { BottomSheet } from './BottomSheet'
import { HabitDetailPane } from './HabitDetailPane'

/**
 * A habit's detail opened away from the Habits matrix (Home's Habits card): a centred Liquid
 * Glass window on a wide screen, a bottom sheet on a phone. Same content as the matrix drawer.
 */
export function HabitDetailDialog({
  row,
  span,
  asOf,
  onClose,
  onChanged,
}: {
  row: HabitSpanRow | null
  span: HabitSpan
  asOf: string
  onClose: () => void
  onChanged?: () => Promise<void> | void
}) {
  const wide = useMediaQuery('(min-width: 640px)')
  const reduce = useReducedMotion()
  const pane =
    row === null ? null : (
      <HabitDetailPane row={row} span={span} asOf={asOf} onClose={onClose} onChanged={onChanged} />
    )
  if (!wide) {
    return (
      <BottomSheet open={row !== null} title={row?.habit.name ?? 'Habit'} onClose={onClose}>
        {pane}
      </BottomSheet>
    )
  }
  return (
    <DialogPrimitive.Root open={row !== null} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {row !== null && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/40"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={reduce ? FADE : { duration: 0.25 }}
              />
            </DialogPrimitive.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-6">
              <DialogPrimitive.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  className="hm-glass pointer-events-auto max-h-[85dvh] w-full max-w-3xl overflow-y-auto rounded-[32px] outline-none"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
                  transition={reduce ? FADE : SPRING_SOFT}
                >
                  <DialogPrimitive.Title className="sr-only">
                    {row.habit.name}
                  </DialogPrimitive.Title>
                  {pane}
                </motion.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}
