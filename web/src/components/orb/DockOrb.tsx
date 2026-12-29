import { ChevronUp, Mic } from 'lucide-react'
import {
  AnimatePresence,
  animate,
  motion,
  type Transition,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useLocation } from 'react-router-dom'

import { ChosenBackdrop } from '@/components/glass/ChosenBackdrop'
import { InputDialog } from '@/components/orb/InputDialog'
import { LiveOrb } from '@/components/orb/LiveOrb'
import { type Choice, type Flow, OrbWheel } from '@/components/orb/OrbWheel'
import { MENU_TONES, type OrbAdds, useOrbMenu } from '@/components/orb/useOrbMenu'
import { readStored, writeStored } from '@/lib/devicePreference'
import { FADE } from '@/lib/motion'
import { followSource, stopWithoutOrb } from '@/lib/orbPlayer'
import { type Point, type SliceAt, sliceAt, wheelCentre, wheelSize } from '@/lib/orbWheel'
import { cn } from '@/lib/utils'
import { toggleVoice, useVoicePhase } from '@/lib/voiceSignal'

/** Past this many pixels a press is a drag, not a tap. */
const DRAG_START = 6
/** Held this long without moving, a press opens the menu. */
const HOLD_MS = 260
/** Once it has opened, the finger has to move this far before it chooses. */
const CHOOSE_START = 26
/** Dragged this far down from the middle, the orb goes one step back. */
const PULL_BACK = 60
/** Frames a second while nothing happens: it only breathes, on every page, all day. */
const REST_FPS = 20
/** While Atlas listens the orb rises a little and grows. */
const LISTENING = { rise: 8, scale: 1.25 }
/** The canvas is wider than the glass: the halo around it. */
const HALO = 0.74

/** Set once the menu has been opened on this device: the hint over the orb has done its job. */
const FOUND_KEY = 'atlas-orb-found'

const MOVE: Transition = { type: 'spring', stiffness: 480, damping: 38, restDelta: 0.001 }

const viewSize = () => ({
  width: document.documentElement.clientWidth,
  height: window.innerHeight,
})

type Press = {
  id: number
  from: Point
  /** The menu was open when it started. */
  was: boolean
  moved: boolean
  /** It opened the menu, here. */
  opened: Point | null
  /** It has been on a slice of the level, so Back and Close count too. */
  armed: boolean
}

/** The level a path leads to. An area that is gone (nothing left to answer) ends the way there. */
function levelAt(first: Choice[], path: readonly string[]) {
  const way: Choice[] = []
  for (const id of path) {
    const next = (way.at(-1)?.items ?? first).find((choice) => choice.id === id)
    if (next?.items === undefined) break
    way.push(next)
  }
  const level = way.at(-1) ?? null
  return { level, inside: way.map((choice) => choice.id), choices: level?.items ?? first }
}

export type DockOrbProps = {
  search: string
  inboxCount: number
  answers: number
  adds: OrbAdds
  /** The dock is on the screen. */
  shown: boolean
  /** The menu opened or closed. */
  onOpenChange: (open: boolean) => void
  onFocus: () => void
  onBlur: (event: FocusEvent<HTMLElement>) => void
}

/**
 * The orb in the middle of the dock. It shows what Atlas is doing (a sound playing, listening,
 * working). Press it to speak. Drag it up, or hold it, and it grows into the middle of the screen
 * with its menu around it (`OrbWheel`): choose an area and it moves inside the orb, which takes its
 * colour, and its own slices open. It works in one movement (drag, slide, let go) or in several
 * presses. While Atlas listens, a press sends what you said.
 */
export function DockOrb({
  search,
  inboxCount,
  answers,
  adds,
  shown,
  onOpenChange,
  onFocus,
  onBlur,
}: DockOrbProps) {
  const { pathname } = useLocation()
  const reduced = useReducedMotion() === true
  const phase = useVoicePhase()
  const listening = phase === 'listening'
  const [open, setOpen] = useState(false)
  // The menu stays drawn while it folds away, and shows a little while the orb is on its way up.
  const [drawn, setDrawn] = useState(false)
  const [path, setPath] = useState<string[]>([])
  const [hot, setHot] = useState<SliceAt | null>(null)
  const [byKeyboard, setByKeyboard] = useState(false)
  const [found, setFound] = useState(() => readStored(FOUND_KEY) !== null)
  const [view, setView] = useState(viewSize)
  const size = wheelSize(view)
  const menu = useOrbMenu({ open: open || drawn, search, inboxCount, answers, adds })

  // From its place in the dock.
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const radius = useMotionValue(size.rest)
  const grow = useMotionValue(0)
  const scale = useTransform(() => radius.get() / size.big)
  const shade = useTransform(() => Math.max(0, Math.min(1, grow.get())))
  const holderRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const press = useRef<Press | null>(null)
  const holding = useRef<number | undefined>(undefined)
  const flow = useRef<Flow>({ from: 1, to: 1, chosen: null })
  const openRef = useRef(open)
  openRef.current = open

  const { level, inside, choices } = levelAt(menu.choices, path)

  /** Where the orb rests, on the screen; the dock sliding away does not count. */
  const restPoint = useCallback((): Point => {
    const holder = holderRef.current
    return { x: holder?.offsetLeft ?? 0, y: holder?.offsetTop ?? 0 }
  }, [])

  /** Where the menu opens: straight above the orb's place in the dock. */
  const middleOf = useCallback(
    (screen: { width: number; height: number }): Point => ({
      x: restPoint().x,
      y: wheelCentre(screen, wheelSize(screen)).y,
    }),
    [restPoint],
  )

  const move = useCallback(
    (to: Point & { radius: number; grow: number }, done?: () => void) => {
      const transition = reduced ? FADE : MOVE
      animate(x, to.x, transition)
      animate(y, to.y, transition)
      animate(radius, to.radius, transition)
      animate(grow, to.grow, { ...transition, onComplete: done })
    },
    [reduced, x, y, radius, grow],
  )

  /** Into the dock, or a little above it while Atlas listens. */
  const rest = useCallback(() => {
    const { rest: resting } = wheelSize(viewSize())
    move(
      {
        x: 0,
        y: listening ? -LISTENING.rise : 0,
        radius: listening ? resting * LISTENING.scale : resting,
        grow: 0,
      },
      () => {
        if (openRef.current || press.current?.moved) return
        setDrawn(false)
        setPath([])
      },
    )
  }, [move, listening])

  /** Into the middle of the screen. */
  const centre = useCallback(() => {
    const now = viewSize()
    const shape = wheelSize(now)
    const middle = middleOf(now)
    const from = restPoint()
    move({ x: middle.x - from.x, y: middle.y - from.y, radius: shape.big, grow: 1 })
  }, [move, middleOf, restPoint])

  const show = useCallback((keyboard = false) => {
    flow.current = { from: 1, to: 1, chosen: null }
    setPath([])
    setHot(null)
    setByKeyboard(keyboard)
    setDrawn(true)
    setOpen(true)
    setFound(true)
    writeStored(FOUND_KEY, '1')
  }, [])
  const close = useCallback(() => {
    setOpen(false)
    setHot(null)
  }, [])

  useEffect(() => {
    onOpenChange(open)
    if (open) centre()
    else rest()
  }, [open, centre, rest, onOpenChange])

  // Without an orb nothing here could stop the sound, so it stops with it.
  useEffect(() => stopWithoutOrb, [])
  useEffect(() => () => window.clearTimeout(holding.current), [])

  useEffect(() => {
    const onResize = () => {
      setView(viewSize())
      if (openRef.current) centre()
      else radius.jump(wheelSize(viewSize()).rest)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [centre, radius])

  // The page behind stops blurring once the menu shows, and fades away while it is open
  // (`data-orb` in `index.css`).
  useEffect(() => {
    if (!drawn) return
    document.documentElement.dataset.orb = open ? 'open' : 'near'
    return () => {
      delete document.documentElement.dataset.orb
    }
  }, [drawn, open])

  // The menu belongs to the page it opened on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every change of page
  useEffect(() => close(), [pathname, close])

  const point = (slice: SliceAt | null) => {
    if (slice === hot) return
    // A tick under the finger as it passes from slice to slice, where the phone can.
    if (slice !== null && press.current !== null) navigator.vibrate?.(5)
    setHot(slice)
  }

  /** The slice at a place on the screen. */
  function under(event: { clientX: number; clientY: number }): SliceAt | null {
    if (!open) return null
    const middle = middleOf(view)
    const from = { x: event.clientX - middle.x, y: event.clientY - middle.y }
    return sliceAt(from, size, choices.length, inside.length > 0)
  }

  function back() {
    if (inside.length === 0) {
      close()
      if (byKeyboard) buttonRef.current?.focus()
      return
    }
    flow.current = { from: 1.3, to: 0.3, chosen: null }
    setHot(null)
    setPath(inside.slice(0, -1))
  }

  function use(slice: SliceAt) {
    if (slice === 'back') return back()
    if (slice === 'close') {
      close()
      if (byKeyboard) buttonRef.current?.focus()
      return
    }
    const choice = choices[slice]
    if (choice === undefined) return
    if (choice.items !== undefined) {
      flow.current = { from: 0.3, to: 1.3, chosen: choice.id }
      setHot(null)
      setPath([...inside, choice.id])
      return
    }
    if (choice.stays !== true) {
      close()
      if (byKeyboard) buttonRef.current?.focus()
    }
    choice.run?.()
  }

  /** What a press on the orb does. */
  function tap() {
    if (inside.length > 0 && open) return back()
    if (open) close()
    toggleVoice()
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const from = { x: event.clientX, y: event.clientY }
    press.current = {
      id: event.pointerId,
      from,
      was: open,
      moved: false,
      opened: null,
      armed: false,
    }
    window.clearTimeout(holding.current)
    if (open || listening) return
    holding.current = window.setTimeout(() => {
      if (press.current === null || press.current.moved) return
      press.current.opened = from
      navigator.vibrate?.(10)
      show()
    }, HOLD_MS)
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const now = press.current
    if (now === null || now.id !== event.pointerId) return
    const [dx, dy] = [event.clientX - now.from.x, event.clientY - now.from.y]
    if (!now.moved) {
      if (Math.hypot(dx, dy) < DRAG_START) return
      now.moved = true
      window.clearTimeout(holding.current)
    }
    if (now.opened !== null) {
      const away = Math.hypot(event.clientX - now.opened.x, event.clientY - now.opened.y)
      const slice = away > CHOOSE_START ? under(event) : null
      if (typeof slice === 'number') now.armed = true
      // On the way up from the dock Close comes first: it counts only after another slice.
      point(typeof slice === 'number' || now.armed ? slice : null)
    } else if (now.was) {
      point(under(event))
      const middle = middleOf(view)
      const from = restPoint()
      // It gives a little toward the finger.
      x.set(middle.x - from.x + dx * 0.15)
      y.set(middle.y - from.y + Math.max(-20, Math.min(60, dy * 0.25)))
    } else if (!listening) lift(event, dx, dy)
  }

  /** On its way up it follows the finger and grows, and the menu starts to open round it. */
  function lift(event: PointerEvent, dx: number, dy: number) {
    const up = Math.max(0, Math.min(1, -dy / size.lift))
    if (up >= 1 && press.current !== null) {
      press.current.opened = { x: event.clientX, y: event.clientY }
      navigator.vibrate?.(12)
      show()
      return
    }
    if (up > 0 && !drawn) {
      flow.current = { from: 1, to: 1, chosen: null }
      setPath([])
      setDrawn(true)
    }
    x.jump(dx * 0.4)
    y.jump(Math.min(dy, 0) + Math.max(dy, 0) * 0.15)
    radius.jump(size.rest + (size.big * 0.82 - size.rest) * up)
    grow.jump(up * 0.6)
  }

  function onPointerEnd(event: PointerEvent<HTMLButtonElement>) {
    window.clearTimeout(holding.current)
    const was = press.current
    if (was === null || was.id !== event.pointerId) return
    press.current = null
    const left = event.type === 'pointercancel'
    if (was.opened !== null || was.was) {
      const slice = hot
      setHot(null)
      if (was.was) centre()
      if (left) return
      if (slice !== null) use(slice)
      else if (!was.moved && was.was) tap()
      else if (was.was && event.clientY - was.from.y > PULL_BACK) back()
    } else if (was.moved) rest()
    else if (!left) tap()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowUp' && !open && !listening) show(true)
    else if (event.key === 'Escape' && open) back()
    else return
    event.preventDefault()
  }

  const name = level?.short ?? level?.label
  return (
    <>
      {/* Other pages have it behind them already (`components/Layout.tsx`). */}
      {drawn && pathname === '/' && <ChosenBackdrop />}
      {drawn && (
        <motion.div
          aria-hidden
          data-testid="orb-shade"
          className={cn(
            'orb-shade fixed inset-0 z-30 touch-none',
            !open && 'pointer-events-none',
            hot !== null && 'cursor-pointer',
          )}
          style={{ opacity: shade }}
          onPointerDown={(event) => point(under(event))}
          onPointerMove={(event) => point(under(event))}
          onPointerLeave={() => point(null)}
          onPointerUp={(event) => {
            if (event.button > 0) return
            const slice = under(event)
            const middle = middleOf(view)
            // A finger that lifts is nowhere; a mouse still is.
            if (event.pointerType !== 'mouse') point(null)
            if (slice !== null) use(slice)
            else if (Math.hypot(event.clientX - middle.x, event.clientY - middle.y) > size.outer)
              close()
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            close()
          }}
        />
      )}
      <div
        ref={holderRef}
        data-shown={shown}
        className={cn(
          'dock-slide dock-slide-orb fixed bottom-[calc(2.75rem+env(safe-area-inset-bottom))] left-1/2 z-30 size-0',
          !shown && 'pointer-events-none opacity-0',
        )}
      >
        {!found && !open && !listening && (
          <ChevronUp
            aria-hidden
            className="orb-hint pointer-events-none absolute -left-2.5 size-5"
            style={{ bottom: size.rest + 6 }}
          />
        )}
        <motion.div className="absolute top-0 left-0" style={{ x, y, willChange: 'transform' }}>
          {drawn && (
            <OrbWheel
              name={level?.label ?? 'Atlas'}
              choices={choices}
              path={inside}
              hot={hot}
              size={size}
              grow={grow}
              flow={flow}
              tones={MENU_TONES}
              byKeyboard={byKeyboard && open}
              onHot={point}
              onUse={use}
              onEscape={back}
              onLeave={() => {
                close()
                buttonRef.current?.focus()
              }}
            />
          )}
          <motion.button
            ref={buttonRef}
            type="button"
            aria-label={
              listening
                ? 'Send what you said'
                : level === null
                  ? 'Speak to Atlas'
                  : `Back from ${name}`
            }
            aria-keyshortcuts={open ? undefined : 'ArrowUp'}
            title={open || listening ? undefined : 'Press to speak, drag up for the menu'}
            style={{
              scale,
              willChange: 'transform',
              width: size.big * 2,
              height: size.big * 2,
              margin: -size.big,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onBlur={onBlur}
            onContextMenu={(event) => {
              // The right button; on a touch screen the same event comes with a long press.
              event.preventDefault()
              if (press.current === null && !listening && !open) show()
            }}
            onClick={(event) => event.detail === 0 && tap()}
            className="dock-orb absolute top-0 left-0 block cursor-grab touch-none rounded-full select-none focus-visible:outline-none active:cursor-grabbing"
          >
            <span
              className="pointer-events-none absolute"
              style={{ inset: `${((1 - 1 / HALO) / 2) * 100}%` }}
            >
              <LiveOrb
                paused={!shown}
                restFps={REST_FPS}
                tint={level?.tone ?? null}
                className="size-full"
              />
            </span>
            <AnimatePresence initial={false}>
              {open && (
                <motion.span
                  key={inside.join('/')}
                  aria-hidden
                  initial={{ opacity: 0, scale: reduced ? 1 : 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: reduced ? 1 : 0.7 }}
                  transition={reduced ? FADE : MOVE}
                  className="dock-orb-mark pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-1"
                >
                  <span className="size-9 md:size-13 [&>svg]:size-full">
                    {level?.icon ?? <Mic />}
                  </span>
                  {level !== null && (
                    <span className="font-display text-sm leading-tight font-semibold md:text-xl">
                      {name}
                    </span>
                  )}
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </motion.div>
      </div>
      {menu.problem !== null && open && level?.id === 'sound' && (
        <p
          role="status"
          className="orb-name fixed bottom-8 left-1/2 z-30 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-full px-4 py-2 text-xs text-bad"
        >
          {menu.problem}
        </p>
      )}
      <InputDialog
        open={menu.choosingInput}
        onOpenChange={menu.setChoosingInput}
        onPick={(id) => {
          menu.setChoosingInput(false)
          void followSource('input', id)
        }}
      />
    </>
  )
}
