import {
  AnimatePresence,
  animate,
  motion,
  type Transition,
  useMotionValue,
  useReducedMotion,
} from 'motion/react'
import {
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { MorphPill } from '@/components/glass/MorphPill'
import { DOCK_ICONS } from '@/components/shell/DockIcons'
import { nearDock, nextDockIndex, useDockMode } from '@/lib/dock'
import { DESTINATIONS, type Destination, type DestinationId, SETTINGS } from '@/lib/nav'
import { cn } from '@/lib/utils'

/** How long the dock stays after the pointer leaves it, and after Atlas opens. */
const HIDE_DELAY_MS = 700
const FIRST_LOOK_MS = 1800

type DockProps = {
  active: DestinationId
  /** The query string to carry (the "As of" date), without the leading `?`. */
  search: string
  inboxCount: number
}

function inboxBadge(destination: Destination, inboxCount: number): number | null {
  return destination.id === 'quests' ? inboxCount : null
}

function hoverScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches === true
}

/**
 * When the dock shows. Always shown in "Always show". Otherwise it shows for a moment when Atlas
 * opens, then hides to a small handle until you reach for it: with a mouse, by moving the
 * pointer near the bottom centre (or to the very bottom edge). On a touch screen it stays until
 * you scroll down and comes back when you scroll up or reach the end of the page. Anywhere,
 * pressing the handle or tabbing into the dock shows it, and it stays while the pointer or
 * keyboard focus is on it.
 */
function useDockReveal(dockRef: RefObject<HTMLElement | null>) {
  const pinned = useDockMode() === 'always'
  const [shown, setShown] = useState(true)
  const timer = useRef<number | undefined>(undefined)
  const near = useRef(false)
  const focused = useRef(false)

  const clear = useCallback(() => window.clearTimeout(timer.current), [])
  const reveal = useCallback(() => {
    clear()
    setShown(true)
  }, [clear])
  const hideLater = useCallback(
    (delay = HIDE_DELAY_MS) => {
      clear()
      if (pinned) return
      timer.current = window.setTimeout(() => {
        if (!near.current && !focused.current) setShown(false)
      }, delay)
    },
    [clear, pinned],
  )

  useEffect(() => {
    setShown(true)
    // With a mouse, a first look, then out of the way; on a touch screen, until you scroll down.
    if (!pinned && hoverScreen()) hideLater(FIRST_LOOK_MS)
    return clear
  }, [pinned, hideLater, clear])

  // A mouse: show near the bottom centre, hide a moment after leaving.
  useEffect(() => {
    if (pinned) return
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const width = dockRef.current?.offsetWidth ?? 360
      const view = { width: window.innerWidth, height: window.innerHeight }
      // Once shown, the zone reaches over the dock and its grown icons.
      const zone = near.current ? 120 : 64
      const isNear = nearDock(event.clientX, event.clientY, view, width, zone)
      if (isNear && !near.current) {
        near.current = true
        reveal()
      } else if (!isNear && near.current) {
        near.current = false
        hideLater()
      }
    }
    const onLeave = () => {
      if (near.current) {
        near.current = false
        hideLater()
      }
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
    }
  }, [pinned, dockRef, reveal, hideLater])

  // A touch screen: hide while scrolling down, show on scrolling up or at the end of the page.
  useEffect(() => {
    if (pinned || hoverScreen()) return
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const atEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 4
      if (atEnd || y < last - 8) reveal()
      else if (y > last + 8 && y > 80 && !focused.current) {
        clear()
        setShown(false)
      }
      if (Math.abs(y - last) > 8) last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [pinned, reveal, clear])

  return {
    shown: pinned || shown,
    reveal,
    onFocus: () => {
      focused.current = true
      reveal()
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
      focused.current = false
      if (hoverScreen()) hideLater()
    },
  }
}

/** Release after a press: a soft spring that overshoots to about 1.03 before settling at 1. */
const RELEASE: Transition = { type: 'spring', stiffness: 600, damping: 8, mass: 0.6 }
const PRESS: Transition = { type: 'spring', stiffness: 700, damping: 30 }
/** How long an icon plays when its page opens (for touch, where nothing hovers). */
const PLAY_MS = 650

const ITEMS: readonly Destination[] = [...DESTINATIONS, SETTINGS]
const MotionLink = motion.create(Link)

/**
 * The Inbox count on the Quests icon: a glossy amber glass bead (`.bead`). A new count pops in
 * with a liquid overshoot while the old one collapses; the bead itself lags a beat behind when
 * the active pill moves (`swing`), as if it had weight.
 */
function DockBadge({ count, swing }: { count: number; swing: { dir: number; at: number } }) {
  const x = useMotionValue(0)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced || swing.dir === 0 || swing.at === 0) return
    const controls = animate(x, [0, 0], {
      type: 'spring',
      velocity: -swing.dir * 180,
      stiffness: 280,
      damping: 10,
      delay: 0.06,
    })
    return () => controls.stop()
  }, [swing, reduced, x])
  return (
    <motion.span aria-hidden style={{ x }} className="absolute -top-1.5 -right-1.5 z-[2]">
      <AnimatePresence initial={false}>
        {count > 0 && (
          <motion.span
            key={count}
            initial={reduced ? { opacity: 0 } : { scale: 0.3, opacity: 0 }}
            animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={
              reduced
                ? { opacity: 0 }
                : { scale: 0, opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } }
            }
            transition={{ type: 'spring', stiffness: 520, damping: 13 }}
            className="bead absolute top-0 right-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] leading-none md:h-5 md:min-w-5 md:text-xs"
          >
            {count}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.span>
  )
}

type DockItemProps = {
  destination: Destination
  current: boolean
  search: string
  badge: number | null
  swing: { dir: number; at: number }
  tabIndex: number
  onFocusItem: () => void
  onPress: () => void
}

/**
 * One destination: a pill-squircle tile with its icon, the raised pill when it is the page
 * you're on, its name in a small glass label above it while you point at it, and its accessible
 * name. Pressing sinks it to 0.94 with a deeper inner shadow; letting go springs it back past
 * 1. Pointing at it (or opening its page) plays the icon's small motion.
 */
function DockItem({
  destination,
  current,
  search,
  badge,
  swing,
  tabIndex,
  onFocusItem,
  onPress,
}: DockItemProps) {
  const Icon = DOCK_ICONS[destination.id]
  const reduced = useReducedMotion()
  const [playing, setPlaying] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    if (!current || reduced) return
    setPlaying(true)
    const timer = window.setTimeout(() => setPlaying(false), PLAY_MS)
    return () => window.clearTimeout(timer)
  }, [current, reduced])

  return (
    <li className="group relative">
      <span
        aria-hidden
        className="dock-label pointer-events-none absolute bottom-full left-1/2 mb-4 -translate-x-1/2 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100"
      >
        {destination.label}
      </span>
      <MotionLink
        to={{ pathname: destination.to, search }}
        data-dock-link
        data-active={current}
        aria-current={current ? 'page' : undefined}
        tabIndex={tabIndex}
        onFocus={onFocusItem}
        onClick={(event) => {
          // A plain click navigates here; a modified one opens elsewhere and changes nothing.
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) onPress()
        }}
        initial={false}
        animate={playing ? 'play' : 'rest'}
        whileHover={reduced ? undefined : 'play'}
        whileTap={reduced ? undefined : { scale: 0.94, transition: PRESS }}
        transition={{ scale: RELEASE }}
        className="dock-tile relative flex size-11 items-center justify-center rounded-[18px] outline-none md:size-[60px] md:rounded-tile"
      >
        {current && <MorphPill layoutId="dock-pill" />}
        <span className="relative z-[1] flex size-[22px] md:size-[26px]">
          <Icon />
        </span>
        {badge !== null && <DockBadge count={badge} swing={swing} />}
        <span className="sr-only">
          {destination.label}
          {badge !== null && badge > 0 && <>, {badge} in your Inbox to sort</>}
        </span>
      </MotionLink>
    </li>
  )
}

/**
 * The navigation dock: a floating liquid glass capsule at the bottom centre, over the page,
 * holding Home, Quests, Habits, Stats and Library and, past a thin glowing divider, Settings. The
 * page you're on sits on a raised glass pill lit warm from inside, which glides to the next icon
 * when you change page. The keyboard reaches the dock as one stop (the page you're on); the arrow
 * keys, Home and End move between icons. Unless Settings > Appearance says "Always show", the
 * dock hides to a small handle until you reach for it (`useDockReveal`).
 */
export function Dock({ active, search, inboxCount }: DockProps) {
  const dockRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const { shown, reveal, onFocus, onBlur } = useDockReveal(dockRef)
  // The pill moves the moment you press, not when the next page has loaded and taken over.
  const [pressed, setPressed] = useState<DestinationId | null>(null)
  useEffect(() => {
    void active
    setPressed(null)
  }, [active])
  const shownActive = pressed ?? active
  const activeIndex = ITEMS.findIndex((item) => item.id === shownActive)
  const [focusIndex, setFocusIndex] = useState(activeIndex)
  useEffect(() => setFocusIndex(activeIndex), [activeIndex])

  // Which way the pill went last, for the badge's lag.
  const previous = useRef(activeIndex)
  const [swing, setSwing] = useState({ dir: 0, at: 0 })
  useEffect(() => {
    const dir = Math.sign(activeIndex - previous.current)
    previous.current = activeIndex
    if (dir !== 0) setSwing({ dir, at: performance.now() })
  }, [activeIndex])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const next = nextDockIndex(event.key, focusIndex, ITEMS.length)
    if (next === null) return
    event.preventDefault()
    setFocusIndex(next)
    listRef.current?.querySelectorAll<HTMLElement>('[data-dock-link]')[next]?.focus()
  }

  const item = (destination: Destination, index: number) => (
    <DockItem
      key={destination.id}
      destination={destination}
      current={destination.id === shownActive}
      onPress={() => setPressed(destination.id)}
      search={search}
      badge={inboxBadge(destination, inboxCount)}
      swing={swing}
      tabIndex={index === focusIndex ? 0 : -1}
      onFocusItem={() => setFocusIndex(index)}
    />
  )

  return (
    <>
      {/* The handle: where the dock waits while hidden. Pointer and touch only; the keyboard
          reaches the dock itself, which shows on focus. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        onClick={reveal}
        onPointerEnter={reveal}
        className={cn(
          'fixed left-1/2 z-30 flex h-6 w-24 -translate-x-1/2 cursor-pointer items-end justify-center pb-1',
          'bottom-[env(safe-area-inset-bottom)] motion-safe:transition-opacity motion-safe:duration-200',
          shown ? 'pointer-events-none opacity-0' : 'opacity-100',
        )}
      >
        <span className="glass block h-1.5 w-12 rounded-full" />
      </button>
      <div
        ref={dockRef}
        data-shown={shown}
        className={cn(
          'dock-slide fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2',
          shown ? 'opacity-100' : 'pointer-events-none translate-y-[calc(100%+1.5rem)] opacity-0',
        )}
      >
        <Glass
          as="nav"
          aria-label="Primary"
          radius={999}
          onFocus={onFocus}
          onBlur={onBlur}
          className="dock-pane relative rounded-full px-2 py-1.5 md:px-4 md:py-2.5"
        >
          <ul ref={listRef} onKeyDown={onKeyDown} className="flex items-center gap-0.5 md:gap-3.5">
            {DESTINATIONS.map((destination, index) => item(destination, index))}
            <li aria-hidden className="dock-divider mx-1 h-7 w-px md:mx-1.5 md:h-10" />
            {item(SETTINGS, DESTINATIONS.length)}
          </ul>
        </Glass>
      </div>
    </>
  )
}
