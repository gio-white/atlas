import * as PopoverPrimitive from '@radix-ui/react-popover'
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import '@/components/calendar/calendar.css'
import { MonthGrid } from '@/components/calendar/CalendarGrids'
import { useFigures } from '@/components/calendar/useFigures'
import type { OpenCalendar } from '@/lib/asOf'
import {
  heatReading,
  monthOf,
  monthTitle,
  readHeatChoice,
  sameDayInMonth,
  shiftMonth,
  stepDay,
} from '@/lib/calendar'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { cn, todayIso } from '@/lib/utils'

const roundButton =
  'press inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-[var(--quiet-fill)] hover:text-ink focus-visible:outline-none'
const pillButton =
  'press inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-[var(--quiet-fill)] px-4 text-sm font-medium text-ink hover:bg-[var(--quiet-fill-hover)] focus-visible:outline-none'

/**
 * The large calendar in miniature, hanging under the date (`children` is the date's button): one
 * month with the heat map you last picked. Pressing a day shows the page as of it; **Open
 * calendar** grows into the large one on the month shown.
 */
export function CalendarPreview({
  day,
  onPick,
  onOpenCalendar,
  children,
}: {
  /** The day the page shows. */
  day: string
  onPick: (day: string) => void
  onOpenCalendar: OpenCalendar
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const reduce = useReducedMotion()
  const paneRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const expanding = useRef(false)
  const folded = reduce ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -6 }

  function expand(on: string) {
    const from = paneRef.current?.getBoundingClientRect() ?? null
    // The date takes focus first, so closing the large calendar comes back to it.
    expanding.current = true
    triggerRef.current?.focus({ preventScroll: true })
    setOpen(false)
    onOpenCalendar(on, from)
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger ref={triggerRef} asChild>
        {children}
      </PopoverPrimitive.Trigger>
      <AnimatePresence>
        {open && (
          <PopoverPrimitive.Portal forceMount>
            <PopoverPrimitive.Content
              asChild
              forceMount
              align="start"
              sideOffset={10}
              collisionPadding={8}
              aria-label="Calendar"
              // The arrow keys work at once: focus starts on the day shown.
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                expanding.current = false
                paneRef.current
                  ?.querySelector<HTMLElement>('[data-day][aria-pressed="true"]')
                  ?.focus({ preventScroll: true })
              }}
              onCloseAutoFocus={(event) => {
                if (expanding.current) event.preventDefault()
              }}
            >
              <motion.div
                ref={paneRef}
                className="cal-pane cal-preview z-50 flex w-[19.5rem] flex-col gap-3 rounded-card p-4 outline-none"
                initial={folded}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={folded}
                transition={reduce ? FADE : { ...SPRING_SOFT, opacity: { duration: 0.16 } }}
              >
                <Preview
                  day={day}
                  onPick={(next) => {
                    setOpen(false)
                    onPick(next)
                  }}
                  onExpand={expand}
                />
              </motion.div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        )}
      </AnimatePresence>
    </PopoverPrimitive.Root>
  )
}

function Preview({
  day,
  onPick,
  onExpand,
}: {
  day: string
  onPick: (day: string) => void
  onExpand: (day: string) => void
}) {
  const today = todayIso()
  const [month, setMonth] = useState(monthOf(day))
  const [pointed, setPointed] = useState<string | null>(null)
  const { figures, failed } = useFigures('month', month)
  const heat = readHeatChoice()
  const measure = heat === 'off' ? null : heat
  const shown = useMemo(
    () => [...figures.values()].filter((row) => row.day.startsWith(month) && row.day <= today),
    [figures, month, today],
  )

  // The arrow keys move focus over the days, onto the month they lead to; Enter picks one.
  const gridRef = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState<{ day: string } | null>(null)
  useEffect(() => {
    if (focused === null) return
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-day="${focused.day}"]`)
      ?.focus({ preventScroll: true })
  }, [focused])

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const from = (event.target as HTMLElement).dataset.day
    const next = from === undefined ? null : stepDay(event.key, from, month)
    if (next === null) return
    event.preventDefault()
    setMonth(monthOf(next))
    setFocused({ day: next })
  }

  let line = 'Press a day to show it on this page.'
  if (failed) line = 'Couldn’t load these days. Is Atlas running?'
  else if (measure !== null)
    line = heatReading(measure, pointed === null ? undefined : figures.get(pointed), shown)

  return (
    <>
      <div className="flex items-center gap-1 pl-1">
        <p
          aria-live="polite"
          className="min-w-0 flex-1 truncate font-display text-lg font-semibold text-ink"
        >
          {monthTitle(month)}
        </p>
        <button
          type="button"
          className={roundButton}
          aria-label="Previous month"
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          className={roundButton}
          aria-label="Next month"
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the days inside are the controls; this adds arrow keys over them */}
      <div
        ref={gridRef}
        onKeyDown={onKeyDown}
        data-measure={measure ?? undefined}
        className="cal-heat h-[16.25rem]"
      >
        <MonthGrid
          compact
          month={month}
          today={today}
          picked={day}
          measure={measure}
          figures={figures}
          onPick={onPick}
          onPoint={setPointed}
        />
      </div>
      {/* Its line is kept, so nothing moves as you point at days. */}
      <p className="h-4 truncate px-1 text-xs text-muted" role={failed ? 'alert' : undefined}>
        {line}
      </p>
      <div className="flex gap-2">
        <button type="button" className={pillButton} onClick={() => onPick(today)}>
          Today
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          className={cn(pillButton, 'flex-1')}
          onClick={() => onExpand(sameDayInMonth(day, month))}
        >
          <Maximize2 className="size-4" aria-hidden />
          Open calendar
        </button>
      </div>
    </>
  )
}
