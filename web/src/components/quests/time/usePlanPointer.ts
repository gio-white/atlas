import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'

import { type DragItem, minutesAt, resizedMinutes, spanOf } from '@/lib/planDrag'

/** Movement before a mouse press becomes a drag, and the hold before a touch does. */
const MOUSE_SLOP = 4
const TOUCH_SLOP = 8
const HOLD_MS = 260
/** Distance from the grid's edge where it starts to scroll, and its top speed per frame. */
const EDGE = 44
const EDGE_SPEED = 9
/** How long a drag rests on a day in the day strip before that day opens. */
const DAY_REST_MS = 350

export type DragMode = 'move' | 'resize' | 'create'
export type DragStart = {
  mode: DragMode
  /** What moves. Null when a new session is drawn on empty time. */
  item: DragItem | null
  label: string
  colour: string
  minutes: number
  /** For a resize or a new session: the day and minute that stay put. */
  anchor?: { date: string; start: number }
}
/** Where the session would land. */
export type DropTarget = { date: string; start: number; minutes: number }
export type PlanDrag = DragStart & { x: number; y: number; target: DropTarget | null }

type Options = {
  hourPx: number
  onDrop: (drag: DragStart, target: DropTarget) => void
  onPickDay?: (date: string) => void
}

/**
 * Dragging on the Plan with one set of pointer events for mouse, pen, and touch. (The browser's own
 * drag and drop gives no control over the picture under the pointer, drops a session where the
 * pointer is rather than where its top is, and does not scroll the grid or work well on a phone.)
 *
 * A mouse drags after a few pixels; a finger drags after a short hold, so a swipe still scrolls.
 * Days are found by their `data-day` columns inside `[data-plan-scroller]`, the day strip by
 * `data-pick-day`. Near the grid's top or bottom it scrolls. Escape calls it off.
 */
export function usePlanPointer({ hourPx, onDrop, onPickDay }: Options) {
  const [drag, setDrag] = useState<PlanDrag | null>(null)
  const live = useRef<{ drag: PlanDrag; grab: number } | null>(null)
  const pending = useRef<(() => void) | null>(null)
  const latest = useRef({ onDrop, onPickDay })
  latest.current = { onDrop, onPickDay }

  const begin = useCallback(
    (event: ReactPointerEvent<HTMLElement>, start: DragStart) => {
      if (event.button !== 0 || live.current !== null) return
      pending.current?.()
      const touch = event.pointerType === 'touch'
      const from = { x: event.clientX, y: event.clientY }
      const box = event.currentTarget.getBoundingClientRect()
      // Hold a session where it was picked up; a task from the shelf hangs from its top.
      const grab = start.mode === 'move' && start.item?.kind === 'block' ? from.y - box.top : 0
      let at = from
      let frame = 0
      let rest: { date: string; timer: number } | null = null

      const place = () => {
        const current = live.current
        if (current === null) return
        const target = findTarget(current.drag, at, current.grab, hourPx)
        current.drag = { ...current.drag, x: at.x, y: at.y, target }
        setDrag(current.drag)
      }
      const scroll = () => {
        const scroller = document.querySelector<HTMLElement>('[data-plan-scroller]')
        const view = scroller?.getBoundingClientRect()
        if (scroller && view && at.x > view.left && at.x < view.right && at.y > view.top - EDGE) {
          const head =
            scroller.querySelector('[data-plan-head]')?.getBoundingClientRect().height ?? 0
          const over = at.y - (view.bottom - EDGE)
          const under = view.top + head + EDGE - at.y
          const by = over > 0 ? over : under > 0 ? -under : 0
          if (by !== 0) {
            const before = scroller.scrollTop
            scroller.scrollTop += Math.max(-1, Math.min(1, by / EDGE)) * EDGE_SPEED
            if (scroller.scrollTop !== before) place()
          }
        }
        frame = requestAnimationFrame(scroll)
      }
      const restOnDay = () => {
        const date = dayInStrip(at)
        if (date === (rest?.date ?? null)) return
        if (rest !== null) window.clearTimeout(rest.timer)
        rest =
          date === null
            ? null
            : {
                date,
                timer: window.setTimeout(() => latest.current.onPickDay?.(date), DAY_REST_MS),
              }
      }
      const lift = () => {
        window.clearTimeout(hold)
        live.current = { drag: { ...start, x: at.x, y: at.y, target: null }, grab }
        document.documentElement.dataset.planDragging = start.mode
        place()
        frame = requestAnimationFrame(scroll)
      }
      const stop = () => {
        window.clearTimeout(hold)
        if (rest !== null) window.clearTimeout(rest.timer)
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('keydown', key, true)
        window.removeEventListener('contextmenu', menu, true)
        delete document.documentElement.dataset.planDragging
        pending.current = null
        live.current = null
        setDrag(null)
      }
      const move = (next: PointerEvent) => {
        at = { x: next.clientX, y: next.clientY }
        if (live.current === null) {
          const far = Math.hypot(at.x - from.x, at.y - from.y)
          if (touch) {
            if (far > TOUCH_SLOP) stop()
          } else if (far > MOUSE_SLOP) lift()
          return
        }
        next.preventDefault()
        restOnDay()
        place()
      }
      const up = () => {
        const done = live.current?.drag ?? null
        stop()
        if (done === null) return
        swallowClick()
        if (done.target !== null) latest.current.onDrop(done, done.target)
      }
      const cancel = () => stop()
      const key = (next: KeyboardEvent) => {
        if (next.key !== 'Escape' || live.current === null) return
        next.stopPropagation()
        stop()
        swallowClick()
      }
      // A long press must lift the task, not open the browser's menu.
      const menu = (next: Event) => (touch || live.current !== null) && next.preventDefault()
      const hold = touch ? window.setTimeout(lift, HOLD_MS) : 0

      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('keydown', key, true)
      window.addEventListener('contextmenu', menu, true)
      pending.current = stop
    },
    [hourPx],
  )

  // Once a finger has lifted something, its moves drag instead of scrolling the page. The
  // listener has to be there, and active, before the touch starts.
  useEffect(() => {
    const hold = (event: TouchEvent) => {
      if (live.current !== null && event.cancelable) event.preventDefault()
    }
    window.addEventListener('touchmove', hold, { passive: false })
    return () => {
      window.removeEventListener('touchmove', hold)
      pending.current?.()
    }
  }, [])

  return { drag, begin }
}

/** The click the browser sends after a drag is not a click on what was dragged. */
function swallowClick() {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation()
    event.preventDefault()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

function inside(box: DOMRect, x: number, y: number): boolean {
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom
}

function dayInStrip(at: { x: number; y: number }): string | null {
  for (const node of document.querySelectorAll<HTMLElement>('[data-pick-day]')) {
    if (inside(node.getBoundingClientRect(), at.x, at.y)) return node.dataset.pickDay ?? null
  }
  return null
}

function findTarget(
  drag: DragStart,
  at: { x: number; y: number },
  grab: number,
  hourPx: number,
): DropTarget | null {
  const columns = [...document.querySelectorAll<HTMLElement>('[data-day]')]
  if (drag.mode !== 'move' && drag.anchor !== undefined) {
    const { date, start } = drag.anchor
    const column = columns.find((node) => node.dataset.day === date)
    if (column === undefined) return null
    const minute = pointerMinute(at.y - column.getBoundingClientRect().top, hourPx)
    if (drag.mode === 'resize') return { date, start, minutes: resizedMinutes(start, minute) }
    return { date, ...spanOf(start, minute) }
  }
  const scroller = document.querySelector<HTMLElement>('[data-plan-scroller]')
  if (scroller === null || !inside(scroller.getBoundingClientRect(), at.x, at.y)) return null
  for (const column of columns) {
    const box = column.getBoundingClientRect()
    if (at.x < box.left || at.x >= box.right) continue
    const raw = minutesAt(at.y - grab - box.top, hourPx)
    // Keep the whole session inside its day.
    const start = Math.max(0, Math.min(raw, 24 * 60 - Math.min(drag.minutes, 24 * 60)))
    return { date: column.dataset.day ?? '', start, minutes: drag.minutes }
  }
  return null
}

/** Like `minutesAt`, but the end of the day (24:00) can be reached. */
function pointerMinute(offsetY: number, hourPx: number): number {
  const snapped = Math.round(((offsetY / hourPx) * 60) / 15) * 15
  return Math.max(0, Math.min(24 * 60, snapped))
}
