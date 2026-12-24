import {
  ArrowLeft,
  AudioLines,
  AudioWaveform,
  Cable,
  CalendarCheck,
  CloudRain,
  CornerDownRight,
  Focus,
  Inbox,
  ListChecks,
  Mic,
  PanelRight,
  Play,
  SquareStack,
  Timer,
  Waves,
  Wind,
  X,
} from 'lucide-react'
import {
  AnimatePresence,
  animate,
  motion,
  type Transition,
  useMotionValue,
  useReducedMotion,
} from 'motion/react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { InputDialog } from '@/components/orb/InputDialog'
import { LiveOrb } from '@/components/orb/LiveOrb'
import { OrbRail, type RailItem } from '@/components/orb/OrbRail'
import { useWaiting } from '@/components/orb/useWaiting'
import { DOCK_ICONS } from '@/components/shell/DockIcons'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import { currentSession } from '@/lib/dayDial'
import { FOCUS_PATH, type FocusEntryState, sessionTimerLink } from '@/lib/focus'
import { AMBIENT_SOUNDS, type AmbientSound } from '@/lib/focusAudio'
import { setFocusTools, useFocusTools } from '@/lib/homeHero'
import { useSphereSettings } from '@/lib/homeSphere'
import { FADE, SPRING_SOFT } from '@/lib/motion'
import { activeDestination, DESTINATIONS, SETTINGS } from '@/lib/nav'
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
import { railLayout } from '@/lib/orbRail'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { toggleVoice, useVoicePhase } from '@/lib/voiceSignal'

/** Past this many pixels a press is a drag, not a tap. */
const DRAG_START = 6
/** How far Shift and an arrow key move it. */
const KEY_STEP = 40
/** Frames a second while nothing happens: it only breathes, on every page, all day. */
const REST_FPS = 20

/** This week's heading on Home, where sessions are answered. */
const WEEK_ANCHOR = 'home-this-week'
/** The orb growing and leaning in: soft, with a little life. */
const SPRING_LEAN: Transition = { type: 'spring', stiffness: 340, damping: 25, mass: 0.9 }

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

/** Held this long without moving, a press opens the pages. */
const HOLD_MS = 280
/** How much the orb grows while its rail is open. */
const GROWN = 1.5
/** A session starting within this long is offered first under Timer. */
const SOON_MS = 60 * 60_000

type Mode = 'tools' | 'pages' | 'timer' | 'sound'

const MODE_NAMES: Record<Mode, string> = {
  tools: 'Tools',
  pages: 'Pages',
  timer: 'Focus timer',
  sound: 'Sounds',
}

const SOUND_ICONS: Record<AmbientSound, ReactNode> = {
  rain: <CloudRain />,
  waves: <Waves />,
  brown: <AudioWaveform />,
  white: <Wind />,
}

const BACK: Choice = { id: 'back', label: 'Back', short: 'Back', icon: <ArrowLeft /> }

/** A tile and what it does. `stays` keeps the rail open after it. */
type Choice = RailItem & { stays?: boolean; run?: () => void }

/**
 * The orb on every page: it floats over the page and shows what Atlas is doing (a sound playing,
 * listening, working). Press it and it grows, leans in from the edge and opens its tools on a
 * curved rail (`OrbRail`): talk, a task for the Inbox, a timer, sounds, the sessions to answer,
 * today's habits, and on Home whether the focus tools show. Hold it, or press the right button,
 * for the pages; still holding, slide to one and let go. Drag it anywhere (or Shift and the arrow
 * keys); it stays where you leave it, on this device. While Atlas listens, a press sends what you
 * said.
 */
export function FloatingOrb(props: {
  /** The query string to carry to another page (the "As of" date), without the leading `?`. */
  search: string
  /** Opens a new task for the Inbox. */
  onTask: () => void
}) {
  const { show } = useSphereSettings()
  const { pathname } = useLocation()
  if (show === 'off' || (show === 'home' && pathname !== '/')) return null
  return <Orb {...props} />
}

function Orb({ search, onTask }: { search: string; onTask: () => void }) {
  const navigate = useNavigate()
  const location = useLocation()
  const reduced = useReducedMotion() === true
  const touch = useMediaQuery('(pointer: coarse)')
  const phase = useVoicePhase()
  const { playing, sound, sourceName, problem } = useOrbPlayer()
  const tools = useFocusTools()
  // The rail keeps its tiles while it folds away, so what it shows and whether it is open differ.
  const [mode, setMode] = useState<Mode | null>(null)
  const [open, setOpen] = useState(false)
  const [byKeyboard, setByKeyboard] = useState(false)
  const waiting = useWaiting(open)
  const [choosingInput, setChoosingInput] = useState(false)
  const [held, setHeld] = useState(false)
  const [over, setOver] = useState(false)
  const [place, setPlace] = useState(readPlace)
  const [view, setView] = useState(viewSize)
  const placeRef = useRef(place)
  const [start] = useState(() => placeToPoint(place, viewSize()))
  const x = useMotionValue(start.x)
  const y = useMotionValue(start.y)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const press = useRef<{ id: number; dx: number; dy: number; x: number; y: number } | null>(null)
  const holding = useRef<number | undefined>(undefined)
  /** The press became a drag or a slide along the rail, so its click means nothing. */
  const spent = useRef(false)

  const show = useCallback((next: Mode, keyboard = false) => {
    setMode(next)
    setByKeyboard(keyboard)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  const openRef = useRef(open)
  openRef.current = open
  // Pressed again while it folded away, it is open and keeps its tiles.
  const folded = useCallback(() => !openRef.current && setMode(null), [])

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
  useEffect(() => () => window.clearTimeout(holding.current), [])

  // Keep its part of the screen when the window changes.
  useEffect(() => {
    const onResize = () => {
      const point = placeToPoint(placeRef.current, viewSize())
      x.jump(point.x)
      y.jump(point.y)
      setView(viewSize())
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [x, y])

  // The rail belongs to the page it opened on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every change of page
  useEffect(() => close(), [location.pathname, close])

  const listening = phase === 'listening'

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    if (event.button !== 0) return
    spent.current = false
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (open) return
    x.stop()
    y.stop()
    press.current = {
      id: event.pointerId,
      dx: event.clientX - x.get(),
      dy: event.clientY - y.get(),
      x: event.clientX,
      y: event.clientY,
    }
    window.clearTimeout(holding.current)
    if (listening) return
    holding.current = window.setTimeout(() => {
      // From here the press slides along the rail, which follows it itself.
      press.current = null
      spent.current = true
      navigator.vibrate?.(8)
      show('pages')
    }, HOLD_MS)
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const from = press.current
    if (from === null || from.id !== event.pointerId) return
    if (!spent.current) {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_START) return
      window.clearTimeout(holding.current)
      spent.current = true
      setHeld(true)
    }
    x.set(event.clientX - from.dx)
    y.set(event.clientY - from.dy)
  }

  function onPointerEnd(event: PointerEvent<HTMLButtonElement>) {
    window.clearTimeout(holding.current)
    if (press.current?.id !== event.pointerId) return
    press.current = null
    setHeld(false)
    if (spent.current) moveTo(settle({ x: x.get(), y: y.get() }, viewSize()))
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = ARROWS[event.key]
    if (step !== undefined && event.shiftKey) {
      event.preventDefault()
      close()
      const from = placeToPoint(placeRef.current, viewSize())
      // Away from a side it needs more than one step, or the side would pull it straight back.
      const reach = step[0] === 0 ? KEY_STEP : KEY_STEP * 1.5
      moveTo(settle({ x: from.x + step[0] * reach, y: from.y + step[1] * reach }, viewSize()))
    } else if (event.key === 'ArrowUp' && !listening) {
      event.preventDefault()
      show('pages', true)
    } else if (event.key === 'Escape' && open) {
      close()
    }
  }

  function openFocus(address: string) {
    enterFocusFullscreen()
    navigate(address, {
      state: { from: `${location.pathname}${location.search}` } satisfies FocusEntryState,
    })
  }

  function showWeek() {
    if (location.pathname === '/')
      document
        .getElementById(WEEK_ANCHOR)
        ?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
    else navigate({ pathname: '/', search, hash: WEEK_ANCHOR })
  }

  function toolChoices(): Choice[] {
    const moved = place.x !== DEFAULT_PLACE.x || place.y !== DEFAULT_PLACE.y
    return [
      { id: 'talk', label: 'Talk to Atlas', short: 'Talk', icon: <Mic />, run: toggleVoice },
      { id: 'inbox', label: 'Add to the Inbox', short: 'Inbox', icon: <Inbox />, run: onTask },
      {
        id: 'timer',
        label: 'Focus timer',
        short: 'Timer',
        icon: <Timer />,
        stays: true,
        run: () => setMode('timer'),
      },
      {
        id: 'sound',
        label: playing ? 'Sound, playing' : 'Sound',
        short: 'Sound',
        icon: <AudioLines />,
        lit: playing,
        stays: true,
        run: () => setMode('sound'),
      },
      {
        id: 'answer',
        label: 'Sessions to answer',
        short: 'Answer',
        icon: <CalendarCheck />,
        count: waiting.answers,
        run: showWeek,
      },
      {
        id: 'habits',
        label: 'Habits left today',
        short: 'Habits',
        icon: <ListChecks />,
        count: waiting.habits,
        run: () => navigate({ pathname: '/habits', search }),
      },
      ...(location.pathname === '/'
        ? [
            {
              id: 'focus-tools',
              label: tools === 'shown' ? 'Hide focus tools' : 'Show focus tools',
              short: 'Tools',
              icon: <PanelRight />,
              run: () => setFocusTools(tools === 'shown' ? 'hidden' : 'shown'),
            },
          ]
        : []),
      ...(moved
        ? [
            {
              id: 'corner',
              label: 'Back to the corner',
              short: 'Corner',
              icon: <CornerDownRight />,
              run: () => moveTo(DEFAULT_PLACE),
            },
          ]
        : []),
    ]
  }

  function timerChoices(): Choice[] {
    const next = currentSession(waiting.sessions, new Date())
    const soon =
      next !== null && (next.running || Date.parse(next.item.block.start_at) - Date.now() < SOON_MS)
    return [
      ...(soon
        ? [
            {
              id: 'session',
              label: `${next.item.task.title}, ${Math.round(next.item.block.minutes)} min`,
              short: next.running ? 'Now' : 'Next',
              icon: <Play />,
              lit: true,
              run: () =>
                openFocus(
                  sessionTimerLink(
                    next.item.block.id,
                    next.item.task.title,
                    Math.round(next.item.block.minutes),
                  ),
                ),
            },
          ]
        : []),
      ...[25, 45, 60].map((minutes) => ({
        id: `timer-${minutes}`,
        label: `${minutes} minutes`,
        short: 'min',
        icon: <Minutes>{minutes}</Minutes>,
        run: () => openFocus(`${FOCUS_PATH}?mode=timer&minutes=${minutes}`),
      })),
      {
        id: 'focus',
        label: 'Clock, music and image',
        short: 'Focus',
        icon: <Focus />,
        run: () => openFocus(FOCUS_PATH),
      },
      BACK,
    ]
  }

  function soundChoices(): Choice[] {
    return [
      ...AMBIENT_SOUNDS.map((option) => {
        const on = playing && sourceName === null && sound === option.id
        return {
          id: option.id,
          label: on ? `Stop ${option.label}` : `Play ${option.label}`,
          short: option.label.split(' ')[0],
          icon: SOUND_ICONS[option.id],
          lit: on,
          stays: true,
          run: () => (on ? stopSound() : playSound(option.id)),
        }
      }),
      ...(sourceName === null
        ? [
            {
              id: 'input',
              label: 'Follow an input',
              short: 'Input',
              icon: <Cable />,
              run: () => setChoosingInput(true),
            },
            {
              id: 'tab',
              label: 'Follow a tab',
              short: 'Tab',
              icon: <SquareStack />,
              stays: true,
              run: () => void followSource('share'),
            },
          ]
        : [
            {
              id: 'unfollow',
              label: `Stop following ${sourceName}`,
              short: 'Stop',
              icon: <X />,
              lit: true,
              stays: true,
              run: stopSound,
            },
          ]),
      BACK,
    ]
  }

  function pageChoices(): Choice[] {
    const current = activeDestination(location.pathname)
    return [...DESTINATIONS, SETTINGS].map((page) => {
      const Icon = DOCK_ICONS[page.id]
      return {
        id: page.id,
        label: page.label,
        short: page.label,
        icon: <Icon />,
        lit: page.id === current,
        run: () => navigate({ pathname: page.to, search }),
      }
    })
  }

  const choices =
    mode === null
      ? []
      : { tools: toolChoices, timer: timerChoices, sound: soundChoices, pages: pageChoices }[mode]()

  function use(id: string) {
    const choice = choices.find((one) => one.id === id)
    if (choice === undefined) return
    if (choice.id === 'back') setMode('tools')
    else choice.run?.()
    if (choice.stays !== true && choice.id !== 'back') {
      close()
      if (byKeyboard) buttonRef.current?.focus()
    }
  }

  function back() {
    if (mode === 'timer' || mode === 'sound') return setMode('tools')
    close()
    buttonRef.current?.focus()
  }

  const layout = useMemo(
    () => railLayout(placeToPoint(place, view), Math.max(2, choices.length), view, touch),
    [place, view, choices.length, touch],
  )
  const point = placeToPoint(place, view)
  const lean = {
    x: layout.centre.x - point.x - ORB_SIZE / 2,
    y: layout.centre.y - point.y - ORB_SIZE / 2,
  }

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            key="shade"
            aria-hidden
            className="orb-shade fixed inset-0 z-30 touch-none"
            style={
              {
                '--at-x': `${layout.centre.x}px`,
                '--at-y': `${layout.centre.y}px`,
              } as CSSProperties
            }
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            onContextMenu={(event) => {
              event.preventDefault()
              close()
            }}
          />
        )}
      </AnimatePresence>
      <motion.div
        className="fixed top-0 left-0 z-30"
        style={{ x, y, width: ORB_SIZE, height: ORB_SIZE }}
      >
        {mode !== null && (
          <div
            className="absolute"
            style={{ left: lean.x + ORB_SIZE / 2, top: lean.y + ORB_SIZE / 2 }}
          >
            <OrbRail
              name={MODE_NAMES[mode]}
              items={choices}
              layout={layout}
              shown={open}
              touch={touch}
              byKeyboard={byKeyboard}
              onUse={use}
              onBack={back}
              onClose={close}
              onClosed={folded}
            />
          </div>
        )}
        <motion.button
          ref={buttonRef}
          type="button"
          aria-label={listening ? 'Send what you said' : 'Atlas orb'}
          aria-haspopup={listening ? undefined : 'menu'}
          aria-expanded={listening ? undefined : open}
          title={listening || open ? undefined : 'Press for tools, hold for pages, drag to move'}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
          animate={{
            opacity: 1,
            scale: open ? GROWN : reduced ? 1 : held ? 1.12 : over ? 1.06 : 1,
            x: open ? lean.x : 0,
            y: open ? lean.y : 0,
          }}
          whileTap={reduced || held ? undefined : { scale: open ? GROWN * 0.95 : 0.95 }}
          transition={reduced ? FADE : SPRING_LEAN}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onPointerEnter={(event) => setOver(event.pointerType === 'mouse')}
          onPointerLeave={() => setOver(false)}
          onKeyDown={onKeyDown}
          onContextMenu={(event) => {
            // The right button; on a touch screen the same event comes with a long press.
            event.preventDefault()
            if (press.current !== null || spent.current || listening) return
            if (open && mode === 'pages') close()
            else show('pages')
          }}
          onClick={(event) => {
            if (spent.current && event.detail !== 0) return
            if (listening) toggleVoice()
            else if (open) close()
            else show('tools', event.detail === 0)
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
        </motion.button>
      </motion.div>
      {problem !== null && open && mode === 'sound' && (
        <p
          role="status"
          className="orb-name fixed bottom-24 left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-full px-4 py-2 text-xs text-bad"
        >
          {problem}
        </p>
      )}
      <InputDialog
        open={choosingInput}
        onOpenChange={setChoosingInput}
        onPick={(id) => {
          setChoosingInput(false)
          void followSource('input', id)
        }}
      />
    </>
  )
}

/** Minutes as an icon. */
function Minutes({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-full items-center justify-center font-display text-base leading-none font-semibold tabular-nums">
      {children}
    </span>
  )
}
