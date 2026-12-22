import * as DialogPrimitive from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'

import '@/components/calendar/calendar.css'
import { MonthGrid, YearGrid } from '@/components/calendar/CalendarGrids'
import { DayPanel } from '@/components/calendar/DayPanel'
import { Segmented } from '@/components/glass/Segmented'
import { type DayFigures, getDays } from '@/lib/api'
import {
  type CalendarView,
  daysToLoad,
  HEAT_CHOICES,
  type HeatChoice,
  heatLevel,
  heatSummary,
  MEASURES,
  monthOf,
  monthTitle,
  persistHeatChoice,
  readHeatChoice,
  sameDayInMonth,
  shiftMonth,
} from '@/lib/calendar'
import { shortDay } from '@/lib/dates'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { viewKey } from '@/lib/pageViews'
import { addDays } from '@/lib/timeBlocks'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn, todayIso } from '@/lib/utils'
import { keepView, peekView } from '@/lib/viewCache'

const VIEWS: { id: CalendarView; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
]

const KEY_DAYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
}

/** How far a finger travels sideways to turn the page. */
const SWIPE_PX = 56

const roundButton =
  'glass press relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[var(--glass-ink-dim)] hover:text-ink focus-visible:outline-none'

/** Pages slide the way you move; between a month and its year, the page zooms. */
type Move = { step: number; zoom: number }
const PAGE = {
  enter: ({ step, zoom }: Move) => ({ opacity: 0, x: step * 56, scale: 1 - zoom * 0.08 }),
  rest: { opacity: 1, x: 0, scale: 1 },
  leave: ({ step, zoom }: Move) => ({ opacity: 0, x: step * -56, scale: 1 + zoom * 0.08 }),
}

/**
 * The large calendar, opened from Home's month. It grows out of the month's pane (`from`) into a
 * glass window: a month or a year at a time, an optional heat map of one measure, and the chosen
 * day in full beside it. Mounted only while open.
 */
export function CalendarDialog({
  open,
  day,
  from,
  onClose,
  onShowHome,
}: {
  open: boolean
  /** The day it opens on. */
  day: string
  /** Where the pane that opened it is on screen. */
  from: DOMRect | null
  onClose: () => void
  /** Shows Home as of a day; `''` for today. */
  onShowHome: (day: string) => void
}) {
  const reduce = useReducedMotion()
  // Starts over the pane that was pressed, small, and settles in the middle.
  const start =
    from === null || reduce
      ? { opacity: 0 }
      : {
          opacity: 0,
          x: from.left + from.width / 2 - window.innerWidth / 2,
          y: from.top + from.height / 2 - window.innerHeight / 2,
          scale: 0.4,
        }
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
            <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-2 md:p-6">
              <DialogPrimitive.Content
                asChild
                forceMount
                aria-describedby={undefined}
                // The arrow keys work at once: focus starts on the chosen day.
                onOpenAutoFocus={(event) => {
                  event.preventDefault()
                  const pane = event.currentTarget as HTMLElement
                  pane
                    .querySelector<HTMLElement>('[data-day][aria-pressed="true"]')
                    ?.focus({ preventScroll: true })
                }}
              >
                <motion.div
                  className="cal-pane pointer-events-auto relative flex h-full max-h-[52rem] w-full max-w-6xl flex-col overflow-y-auto rounded-card outline-none lg:flex-row lg:overflow-hidden"
                  initial={start}
                  animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                  exit={start}
                  transition={reduce ? FADE : { ...SPRING_SOFT, opacity: { duration: 0.18 } }}
                >
                  <Calendar day={day} onShowHome={onShowHome} />
                </motion.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}

/** Every day read since the calendar opened, by day; the shown span is read again each time. */
function useFigures(view: CalendarView, month: string) {
  const [figures, setFigures] = useState<ReadonlyMap<string, DayFigures>>(new Map())
  const [failed, setFailed] = useState(false)
  const { start, end } = daysToLoad(view, month)
  useEffect(() => {
    let cancelled = false
    const add = (rows: DayFigures[]) =>
      setFigures((before) => {
        const next = new Map(before)
        for (const row of rows) next.set(row.day, row)
        return next
      })
    const key = viewKey.days(start, end)
    const kept = peekView<DayFigures[]>(key)
    if (kept !== null) add(kept)
    getDays(start, end)
      .then((rows) => {
        keepView(key, rows)
        if (cancelled) return
        add(rows)
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [start, end])
  return { figures, failed }
}

function Calendar({ day, onShowHome }: { day: string; onShowHome: (day: string) => void }) {
  const today = todayIso()
  const [view, setView] = useState<CalendarView>('month')
  const [month, setMonth] = useState(monthOf(day))
  const [picked, setPicked] = useState(day)
  const [move, setMove] = useState<Move>({ step: 0, zoom: 0 })
  const [heat, setHeat] = useState<HeatChoice>(readHeatChoice)
  const [pointed, setPointed] = useState<string | null>(null)
  const { figures, failed } = useFigures(view, month)
  const beside = useMediaQuery('(min-width: 64rem)')
  const measure = heat === 'off' ? null : heat
  const year = month.slice(0, 4)
  const page = view === 'month' ? month : year
  const title = view === 'month' ? monthTitle(month) : year

  const shown = useMemo(
    () => [...figures.values()].filter((row) => row.day.startsWith(page) && row.day <= today),
    [figures, page, today],
  )

  // After an arrow key, focus follows the chosen day onto the page it is on.
  const pagesRef = useRef<HTMLDivElement>(null)
  const followFocus = useRef(false)
  useEffect(() => {
    if (!followFocus.current) return
    followFocus.current = false
    pagesRef.current
      ?.querySelector<HTMLElement>(`[data-page="${page}"] [data-day="${picked}"]`)
      ?.focus({ preventScroll: true })
  }, [picked, page])

  function showMonth(next: string) {
    if (next === month) return
    const samePage = view === 'year' && next.slice(0, 4) === year
    if (!samePage) setMove({ step: next > month ? 1 : -1, zoom: 0 })
    setMonth(next)
  }

  function step(delta: number) {
    showMonth(shiftMonth(month, view === 'month' ? delta : delta * 12))
  }

  function pick(next: string) {
    setPicked(next)
    // Below lg the chosen day sits under the calendar, far below a whole year, so a day pressed
    // in the year opens its month.
    if (view === 'year' && !beside) changeView('month', monthOf(next))
    else showMonth(monthOf(next))
  }

  function changeView(next: CalendarView, at = month) {
    if (next === view) return
    setMove({ step: 0, zoom: next === 'month' ? 1 : -1 })
    setView(next)
    setMonth(at)
  }

  function chooseHeat(next: HeatChoice) {
    setHeat(next)
    persistHeatChoice(next)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const days = KEY_DAYS[event.key]
    const months = event.key === 'PageUp' ? -1 : event.key === 'PageDown' ? 1 : null
    if (days === undefined && months === null) return
    event.preventDefault()
    followFocus.current = true
    pick(
      months === null ? addDays(picked, days) : sameDayInMonth(picked, shiftMonth(month, months)),
    )
  }

  // A sideways swipe turns the page; the press that ends it does not choose a day.
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  function onPointerDown(event: PointerEvent) {
    swiped.current = false
    swipe.current = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY }
  }
  function onPointerUp(event: PointerEvent) {
    const began = swipe.current
    swipe.current = null
    if (began === null) return
    const x = event.clientX - began.x
    if (Math.abs(x) < SWIPE_PX || Math.abs(x) < Math.abs(event.clientY - began.y)) return
    swiped.current = true
    step(x < 0 ? 1 : -1)
  }

  const grid = {
    today,
    picked,
    measure,
    figures,
    onPick: pick,
    onPoint: setPointed,
  }

  return (
    <>
      <div className="flex min-w-0 flex-col gap-4 p-4 md:p-6 lg:min-h-0 lg:flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 pr-12 lg:pr-0">
          <DialogPrimitive.Title
            aria-live="polite"
            className="min-w-0 flex-1 truncate font-display text-xl font-semibold text-ink md:text-3xl"
          >
            {title}
          </DialogPrimitive.Title>
          <div className="flex items-center gap-2 max-md:order-3 max-md:w-full max-md:justify-between">
            <Segmented
              label="Show"
              size="md"
              options={VIEWS}
              value={view}
              onChange={(next) => changeView(next)}
            />
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => pick(today)}
                className="press inline-flex min-h-10 items-center rounded-full bg-[var(--quiet-fill)] px-4 text-sm font-medium text-ink hover:bg-[var(--quiet-fill-hover)] focus-visible:outline-none"
              >
                Today
              </button>
              <button
                type="button"
                className={roundButton}
                aria-label={view === 'month' ? 'Previous month' : 'Previous year'}
                onClick={() => step(-1)}
              >
                <ChevronLeft className="size-5" aria-hidden />
              </button>
              <button
                type="button"
                className={roundButton}
                aria-label={view === 'month' ? 'Next month' : 'Next year'}
                onClick={() => step(1)}
              >
                <ChevronRight className="size-5" aria-hidden />
              </button>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm text-muted">Heat map</span>
          <div className="-mx-4 min-w-0 max-w-[100vw] overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
            <Segmented
              label="Heat map"
              kind="choice"
              options={HEAT_CHOICES}
              value={heat}
              onChange={chooseHeat}
            />
          </div>
        </div>

        {/* biome-ignore lint/a11y/noStaticElementInteractions: the days inside are the controls; this adds arrow keys and swiping over them */}
        <div
          ref={pagesRef}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            swipe.current = null
          }}
          onClickCapture={(event) => {
            if (!swiped.current) return
            swiped.current = false
            event.stopPropagation()
          }}
          data-measure={measure ?? undefined}
          className={cn(
            'cal-heat relative -m-1.5 touch-pan-y overflow-hidden p-1.5 lg:min-h-0 lg:flex-1',
            view === 'month' && 'h-[22rem] md:h-[28rem] lg:h-auto',
          )}
        >
          <AnimatePresence initial={false} mode="popLayout" custom={move}>
            <motion.div
              key={page}
              data-page={page}
              custom={move}
              variants={PAGE}
              initial="enter"
              animate="rest"
              exit="leave"
              transition={{ ...SPRING_SOFT, opacity: { duration: 0.16 } }}
              className="h-full w-full"
            >
              {view === 'month' ? (
                <MonthGrid month={month} {...grid} />
              ) : (
                <YearGrid year={year} onMonth={(next) => changeView('month', next)} {...grid} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <Reading heat={heat} pointed={pointed} figures={figures} shown={shown} failed={failed} />
      </div>

      <div className="cal-side flex min-h-0 shrink-0 flex-col p-4 max-lg:rounded-t-card md:p-6 lg:w-[21rem]">
        <DayPanel day={picked} onShowHome={() => onShowHome(picked === today ? '' : picked)} />
      </div>

      <DialogPrimitive.Close
        className="press absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-[var(--quiet-fill)] hover:text-ink focus-visible:outline-none"
        aria-label="Close"
      >
        <X className="size-5" aria-hidden />
      </DialogPrimitive.Close>
    </>
  )
}

/**
 * The line under the calendar: the day you point at, else the whole month or year in one figure,
 * and the colour's five steps. It keeps its height with the heat map off.
 */
function Reading({
  heat,
  pointed,
  figures,
  shown,
  failed,
}: {
  heat: HeatChoice
  pointed: string | null
  figures: ReadonlyMap<string, DayFigures>
  shown: DayFigures[]
  failed: boolean
}) {
  const measure = heat === 'off' ? null : heat
  const day = pointed === null ? undefined : figures.get(pointed)
  let text = 'Pick a heat map to colour the days.'
  if (failed) text = 'Couldn’t load these days. Is Atlas running?'
  else if (measure !== null && day !== undefined)
    text = `${shortDay(day.day)}: ${
      heatLevel(measure, day) === null ? 'nothing recorded' : MEASURES[measure].long(day)
    }`
  else if (measure !== null) text = heatSummary(measure, shown)
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="min-w-0 text-sm text-muted" role={failed ? 'alert' : undefined}>
        {text}
      </p>
      {measure !== null && (
        <ul
          className="cal-heat flex shrink-0 gap-1"
          data-measure={measure}
          aria-label="What the colours mean"
        >
          {MEASURES[measure].legend.map((label, index) => (
            <li key={label} className="flex w-9 flex-col items-center gap-1">
              <span
                className="cal-swatch h-2 w-full rounded-full"
                data-level={index + 1}
                aria-hidden
              />
              <span className="text-2xs text-muted tabular-nums">{label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
