import { AudioLines, CornerDownRight, Focus, Mic, PanelRight, Timer } from 'lucide-react'
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { InputDialog } from '@/components/orb/InputDialog'
import { LiveOrb } from '@/components/orb/LiveOrb'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FOCUS_PATH, type FocusEntryState } from '@/lib/focus'
import { AMBIENT_SOUNDS } from '@/lib/focusAudio'
import { setFocusTools, useFocusTools } from '@/lib/homeHero'
import { useSphereSettings } from '@/lib/homeSphere'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import {
  DEFAULT_PLACE,
  ORB_SIZE,
  type OrbPlace,
  placeToPoint,
  readPlace,
  savePlace,
  settle,
} from '@/lib/orbPlace'
import {
  followSource,
  playSound,
  stopSound,
  stopUnlessFloating,
  useOrbPlayer,
} from '@/lib/orbPlayer'
import { cn } from '@/lib/utils'
import { toggleVoice, useVoicePhase } from '@/lib/voiceSignal'

/** Past this many pixels a press is a drag, not a tap. */
const DRAG_START = 6
/** How far Shift and an arrow key move it. */
const KEY_STEP = 40
/** Frames a second while nothing happens: it only breathes, on every page, all day. */
const REST_FPS = 20

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** The window without its scrollbar. */
const viewSize = () => ({
  width: document.documentElement.clientWidth,
  height: window.innerHeight,
})

/**
 * The orb on every page: it floats over the page, shows what Atlas is doing (a sound playing,
 * listening, working), and opens a small menu: talk, sounds, a focus timer, Focus, and on Home
 * whether the focus tools show. Drag it
 * anywhere (or Shift and the arrow keys); it stays where you leave it, on this device. While
 * Atlas listens, a press sends what you said.
 */
export function FloatingOrb() {
  const { show } = useSphereSettings()
  const { pathname } = useLocation()
  if (show === 'off' || (show === 'home' && pathname !== '/')) return null
  return <Orb />
}

function Orb() {
  const navigate = useNavigate()
  const location = useLocation()
  const reduced = useReducedMotion() === true
  const phase = useVoicePhase()
  const { playing, sound, sourceName, problem } = useOrbPlayer()
  const tools = useFocusTools()
  const [open, setOpen] = useState(false)
  const [choosingInput, setChoosingInput] = useState(false)
  const [held, setHeld] = useState(false)
  const [place, setPlace] = useState(readPlace)
  const placeRef = useRef(place)
  const [start] = useState(() => placeToPoint(place, viewSize()))
  const x = useMotionValue(start.x)
  const y = useMotionValue(start.y)
  const press = useRef<{ id: number; dx: number; dy: number; x: number; y: number } | null>(null)
  const dragged = useRef(false)

  const moveTo = useCallback(
    (next: OrbPlace) => {
      placeRef.current = next
      setPlace(next)
      savePlace(next)
      const point = placeToPoint(next, viewSize())
      const transition = reduced ? { duration: 0 } : SPRING_SOFT
      animate(x, point.x, transition)
      animate(y, point.y, transition)
    },
    [reduced, x, y],
  )

  // Without an orb on the next page nothing there could stop the sound, so it stops here.
  useEffect(() => stopUnlessFloating, [])

  // Keep its part of the screen when the window changes.
  useEffect(() => {
    const onResize = () => {
      const point = placeToPoint(placeRef.current, viewSize())
      x.jump(point.x)
      y.jump(point.y)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [x, y])

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    // The menu would open on the press; here a press may turn into a drag, so it opens on release.
    event.preventDefault()
    if (event.button !== 0) return
    dragged.current = false
    x.stop()
    y.stop()
    press.current = {
      id: event.pointerId,
      dx: event.clientX - x.get(),
      dy: event.clientY - y.get(),
      x: event.clientX,
      y: event.clientY,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const from = press.current
    if (from === null || from.id !== event.pointerId) return
    if (!dragged.current) {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_START) return
      dragged.current = true
      setHeld(true)
      setOpen(false)
    }
    x.set(event.clientX - from.dx)
    y.set(event.clientY - from.dy)
  }

  function onPointerEnd(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id !== event.pointerId) return
    press.current = null
    setHeld(false)
    if (dragged.current) moveTo(settle({ x: x.get(), y: y.get() }, viewSize()))
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = ARROWS[event.key]
    if (step !== undefined && event.shiftKey) {
      event.preventDefault()
      const from = placeToPoint(placeRef.current, viewSize())
      // Away from a side it needs more than one step, or the side would pull it straight back.
      const reach = step[0] === 0 ? KEY_STEP : KEY_STEP * 1.5
      moveTo(settle({ x: from.x + step[0] * reach, y: from.y + step[1] * reach }, viewSize()))
    } else if (phase === 'listening' && (event.key === 'Enter' || event.key === ' ')) {
      // Sends below, on the click; the menu stays shut.
      event.preventDefault()
      toggleVoice()
    }
  }

  function openFocus(address: string) {
    enterFocusFullscreen()
    navigate(address, {
      state: { from: `${location.pathname}${location.search}` } satisfies FocusEntryState,
    })
  }

  const listening = phase === 'listening'
  const moved = place.x !== DEFAULT_PLACE.x || place.y !== DEFAULT_PLACE.y

  return (
    <motion.div
      className="fixed top-0 left-0 z-30"
      style={{ x, y, width: ORB_SIZE, height: ORB_SIZE }}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: held && !reduced ? 1.12 : 1 }}
      transition={reduced ? FADE : SPRING_SOFT}
    >
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={listening ? 'Send what you said' : 'Atlas orb'}
            title={listening ? undefined : 'Drag to move'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onKeyDown={onKeyDown}
            onClick={(event) => {
              // Enter and Space open the menu themselves; they click with no pointer (detail 0).
              if (dragged.current || event.detail === 0) return
              if (listening) toggleVoice()
              else setOpen((shown) => !shown)
            }}
            className={cn(
              'floating-orb relative block size-full touch-none rounded-full select-none focus-visible:outline-none',
              held ? 'cursor-grabbing' : 'cursor-pointer',
            )}
          >
            <LiveOrb
              restFps={REST_FPS}
              className="pointer-events-none absolute -inset-[18%] size-[136%]"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="end"
          sideOffset={12}
          collisionPadding={12}
          className="menu-pop w-64 rounded-2xl p-1.5"
        >
          <Choice
            icon={<Mic />}
            label="Talk to Atlas"
            hint="Say it, it goes to the Inbox"
            onSelect={toggleVoice}
          />
          <Choice
            icon={<Timer />}
            label="Start a focus timer"
            hint="25 minutes"
            onSelect={() => openFocus(`${FOCUS_PATH}?mode=timer&minutes=25`)}
          />
          <Choice
            icon={<Focus />}
            label="Open Focus"
            hint="Clock, timer, music, image"
            onSelect={() => openFocus(FOCUS_PATH)}
          />
          {location.pathname === '/' && (
            <Choice
              icon={<PanelRight />}
              label={tools === 'shown' ? 'Hide focus tools' : 'Show focus tools'}
              hint="The bar on the right of Home"
              onSelect={() => setFocusTools(tools === 'shown' ? 'hidden' : 'shown')}
            />
          )}
          <DropdownMenuSeparator />
          <p className="flex items-center gap-2 px-3 pt-1.5 pb-1 text-xs text-muted">
            <AudioLines className="size-4" aria-hidden />
            {playing ? 'Playing. Press it again to stop' : 'Play a sound'}
          </p>
          <div className="grid grid-cols-2 gap-1">
            {AMBIENT_SOUNDS.map((option) => {
              const on = playing && sourceName === null && sound === option.id
              return (
                <DropdownMenuItem
                  key={option.id}
                  aria-label={on ? `Stop ${option.label}` : `Play ${option.label}`}
                  className={cn('px-3', on && 'bg-accent/15 text-accent')}
                  onSelect={(event) => {
                    event.preventDefault()
                    if (on) stopSound()
                    else playSound(option.id)
                  }}
                >
                  {option.label}
                </DropdownMenuItem>
              )
            })}
          </div>
          {sourceName === null ? (
            <div className="grid grid-cols-2 gap-1">
              <DropdownMenuItem className="px-3" onSelect={() => setChoosingInput(true)}>
                An input…
              </DropdownMenuItem>
              <DropdownMenuItem className="px-3" onSelect={() => void followSource('share')}>
                A tab…
              </DropdownMenuItem>
            </div>
          ) : (
            <DropdownMenuItem className="bg-good/15 px-3 text-good" onSelect={stopSound}>
              <span className="truncate">Stop following {sourceName}</span>
            </DropdownMenuItem>
          )}
          {problem !== null && (
            <p role="status" className="px-3 pt-1 pb-1.5 text-xs text-bad">
              {problem}
            </p>
          )}
          {moved && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => moveTo(DEFAULT_PLACE)}>
                <CornerDownRight className="size-4 text-muted" aria-hidden />
                Back to the corner
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <InputDialog
        open={choosingInput}
        onOpenChange={setChoosingInput}
        onPick={(id) => {
          setChoosingInput(false)
          void followSource('input', id)
        }}
      />
    </motion.div>
  )
}

function Choice({
  icon,
  label,
  hint,
  onSelect,
}: {
  icon: ReactNode
  label: string
  hint: string
  onSelect: () => void
}) {
  return (
    <DropdownMenuItem onSelect={onSelect} className="gap-3 py-2">
      <span aria-hidden className="text-accent [&>svg]:size-[18px]">
        {icon}
      </span>
      <span className="flex flex-col">
        <span>{label}</span>
        <span className="text-xs text-muted">{hint}</span>
      </span>
    </DropdownMenuItem>
  )
}
