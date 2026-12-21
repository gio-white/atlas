import { Check, Snowflake } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  forwardRef,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'

import type { HabitDayResult } from '@/lib/api'
import { NODE_LOOK } from '@/lib/habitMatrix'
import type { RowAction } from '@/lib/habits'
import { FADE, SPRING_PRESS } from '@/lib/motion'
import { cn } from '@/lib/utils'

import { DayContextMenu, DayMenu } from '../DayMenu'

/**
 * One day of a habit in the matrix: a pill in the row's recessed track. Done lights it peach
 * with a check; a day you can still answer is a dark well that brightens on row hover; a missed
 * day is a fainter well. Pressing sinks it (scale 0.88) and it rebounds on a spring; turning
 * Done sends a soft peach ripple out from it.
 *
 * A day you tick starts a paint stroke on press (`onPaintStart`); the matrix handles the drag.
 * Space or Enter ticks it from the keyboard. A data habit's day opens its day menu instead.
 * Right-click (long press) always opens the day's menu.
 */
export const DayNode = forwardRef<
  HTMLButtonElement,
  {
    result: HabitDayResult
    label: string
    kind: 'toggle' | 'menu' | 'none'
    actions: RowAction[]
    busy: boolean
    compact: boolean
    /** Home's mini matrix: a smaller pill. */
    mini?: boolean
    /** The keyboard's place in the matrix: only one node is in the tab order. */
    tabbable: boolean
    position: { row: number; col: number }
    /** Starts a drag stroke on press; without it a click ticks the day. */
    onPaintStart?: (event: PointerEvent<HTMLButtonElement>) => void
    onToggle: () => void
    onAction: (action: RowAction) => void
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  }
>(function DayNode(
  {
    result,
    label,
    kind,
    actions,
    busy,
    compact,
    mini = false,
    tabbable,
    position,
    onPaintStart,
    onToggle,
    onAction,
    onKeyDown,
  },
  ref,
) {
  const reduce = useReducedMotion()
  const look = NODE_LOOK[result.status]
  const done = look === 'done'
  const [ripple, setRipple] = useState(0)
  const wasDone = useRef(done)
  useEffect(() => {
    if (done && !wasDone.current) setRipple((count) => count + 1)
    wasDone.current = done
  }, [done])

  const box = cn(
    'hm-node relative grid w-full place-items-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--hm-peach)] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
    compact
      ? 'h-5 rounded-[7px]'
      : mini
        ? 'size-4 rounded-full'
        : 'mx-auto h-8 max-w-[3.25rem] rounded-full sm:h-9',
    kind !== 'none' && 'cursor-pointer',
    busy && 'opacity-60',
  )
  const inner = (
    <>
      <AnimatePresence>
        {ripple > 0 && (
          <motion.span
            key={ripple}
            aria-hidden
            className="hm-ripple pointer-events-none absolute inset-0 -z-10 rounded-full"
            initial={{ opacity: 0.9, scale: 0.6 }}
            animate={{ opacity: 0, scale: reduce ? 1 : 2.4 }}
            transition={reduce ? FADE : { duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => setRipple(0)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {done && !compact && (
          <motion.span
            key="check"
            aria-hidden
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
            transition={reduce ? FADE : SPRING_PRESS}
            className="grid place-items-center"
          >
            <Check className={mini ? 'size-2.5' : 'size-4'} strokeWidth={mini ? 3.5 : 2.75} />
          </motion.span>
        )}
      </AnimatePresence>
      {look === 'frozen' && !compact && <Snowflake aria-hidden className="size-3.5 text-blue" />}
      {look === 'missed' && !compact && (
        <span aria-hidden className="h-0.5 w-2.5 rounded-full bg-muted/25" />
      )}
      {look === 'off' && <span aria-hidden className="h-0.5 w-2 rounded-full bg-line" />}
    </>
  )

  const common = {
    'data-look': look,
    'data-row': position.row,
    'data-col': position.col,
    'data-day': result.day,
    title: label,
    'aria-label': label,
    tabIndex: tabbable ? 0 : -1,
    className: box,
  }
  const press = reduce ? undefined : { scale: 0.88 }

  if (kind === 'none') {
    return (
      <span {...common} role="img" onKeyDown={onKeyDown}>
        {inner}
      </span>
    )
  }
  if (kind === 'toggle') {
    return (
      <DayContextMenu actions={actions} onAction={onAction} disabled={busy}>
        <motion.button
          ref={ref}
          type="button"
          {...common}
          aria-pressed={done}
          disabled={busy}
          whileTap={press}
          transition={SPRING_PRESS}
          onPointerDown={(event) => {
            if (event.button === 0) onPaintStart?.(event)
          }}
          onClick={(event) => {
            // With painting, a pointer press is a paint stroke (handled by the matrix); a click
            // without a pointer is the keyboard's Space or Enter.
            if (onPaintStart === undefined || event.detail === 0) onToggle()
          }}
          onKeyDown={onKeyDown}
        >
          {inner}
        </motion.button>
      </DayContextMenu>
    )
  }
  return (
    <DayContextMenu actions={actions} onAction={onAction} disabled={busy}>
      <DayMenu actions={actions} onAction={onAction} disabled={busy}>
        <motion.button
          ref={ref}
          type="button"
          {...common}
          whileTap={press}
          transition={SPRING_PRESS}
          onKeyDown={onKeyDown}
        >
          {inner}
        </motion.button>
      </DayMenu>
    </DayContextMenu>
  )
})
