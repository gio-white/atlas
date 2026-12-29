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
import { RailHighlight } from '@/components/glass/RailHighlight'
import { DockOrb } from '@/components/orb/DockOrb'
import type { OrbAdds } from '@/components/orb/useOrbMenu'
import { DOCK_ICONS } from '@/components/shell/DockIcons'
import { nearDock, nextDockIndex, useDockMode } from '@/lib/dock'
import { useSphereSettings } from '@/lib/homeSphere'
import { DESTINATIONS, type Destination, type DestinationId, SETTINGS } from '@/lib/nav'
import { PHONE, useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { useVoicePhase } from '@/lib/voiceSignal'

/** How long the dock stays after the pointer leaves it, and after Atlas opens. */
const HIDE_DELAY_MS = 700
const FIRST_LOOK_MS = 1800

type DockProps = {
  active: DestinationId
  /** The query string to carry (the "As of" date), without the leading `?`. */
  search: string
  inboxCount: number
  /** Sessions that ended without an answer. */
  answers: number
  /** What the orb's menu can add. */
  adds: OrbAdds
}

/** Everything on Quests that waits for you, as in the orb's menu. */
function questsBadge(destination: Destination, waiting: number): number | null {
  return destination.id === 'quests' ? waiting : null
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
 * keyboard focus is on it, and while the orb is `busy`.
 */
function useDockReveal(dockRef: RefObject<HTMLElement | null>, busy: boolean) {
  const pinned = useDockMode() === 'always' || busy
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

const find = (ids: readonly DestinationId[]) =>
  DESTINATIONS.filter((destination) => ids.includes(destination.id))

/** The tiles on both sides of the orb. The rest is in its menu; without the orb the dock holds
 * everything, Settings past a divider. */
const SIDES = {
  phone: [find(['home', 'quests']), find(['habits', 'prism'])],
  desktop: [find(['home', 'quests', 'habits']), find(['prism', 'library', 'tools'])],
} as const
const MotionLink = motion.create(Link)

/**
 * What waits for you on the Quests icon: a glossy amber glass bead (`.bead`). A new count pops in
 * with a liquid overshoot while the old one collapses; the bead itself lags a beat behind when
 * the page's highlight moves (`swing`), as if it had weight.
 */
function DockBadge({
  count,
  swing,
  named,
}: {
  count: number
  swing: { dir: number; at: number }
  /** Over the icon of a wide tile, not at its corner. */
  named: boolean
}) {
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
    <motion.span
      aria-hidden
      style={{ x }}
      className={cn('absolute -top-1 z-[2]', named ? 'right-2.5' : '-right-1')}
    >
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
            className="bead absolute top-0 right-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-2xs leading-none"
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
  /** The pointer or the keyboard is on it. */
  pointed: boolean
  search: string
  badge: number | null
  swing: { dir: number; at: number }
  tabIndex: number
  /** Its name stands under the icon. */
  named: boolean
  onFocusItem: () => void
  onPoint: () => void
  onPress: () => void
}

/**
 * One destination, a tile: its icon, in your colour on the page you're on,
 * and its accessible name. A soft highlight glides to the tile you point at or tab to, and its
 * name slides out above. Pressing sinks it to 0.94; letting go springs it back past 1. Pointing at
 * it (or opening its page) plays the icon's small motion.
 */
function DockItem({
  destination,
  current,
  pointed,
  search,
  badge,
  swing,
  tabIndex,
  named,
  onFocusItem,
  onPoint,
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
        className="dock-label pointer-events-none absolute bottom-full left-1/2 mb-3.5 rounded-full px-2.5 py-1 text-xs whitespace-nowrap"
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
        onPointerEnter={(event) => event.pointerType === 'mouse' && onPoint()}
        onClick={(event) => {
          // A plain click navigates here; a modified one opens elsewhere and changes nothing.
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) onPress()
        }}
        initial={false}
        animate={playing ? 'play' : 'rest'}
        whileHover={reduced ? undefined : 'play'}
        whileTap={reduced ? undefined : { scale: 0.94, transition: PRESS }}
        transition={{ scale: RELEASE }}
        className={cn(
          'dock-tile relative flex items-center justify-center rounded-2xl outline-none',
          named
            ? 'h-12 w-[4.125rem] flex-col gap-1 max-[22.5rem]:w-14'
            : 'size-11 max-[22.5rem]:w-9 md:w-[52px]',
        )}
      >
        {current && <RailHighlight layoutId="dock-current" className="dock-current" />}
        {pointed && !current && <RailHighlight layoutId="dock-pointed" />}
        <span className="relative z-[1] flex size-[21px]">
          <Icon />
        </span>
        {named && (
          <span aria-hidden className="relative z-[1] text-2xs leading-none font-medium">
            {destination.label}
          </span>
        )}
        {badge !== null && <DockBadge count={badge} swing={swing} named={named} />}
        <span className="sr-only">
          {destination.label}
          {badge !== null && badge > 0 && <>, {badge} waiting for you</>}
        </span>
      </MotionLink>
    </li>
  )
}

/**
 * The navigation dock: a glass rail at the bottom centre, over the page, in the style of the focus
 * tools (22px corners, 6px of padding, 16px tiles), with the orb in its middle (`DockOrb`). On its
 * sides are Home, Quests and Habits, then Prism, Library and Tools; on a phone Home and Quests, then
 * Habits and Prism, with their names. Everything else is in the orb's menu. With the orb off, the dock
 * holds every page and, past a thin glowing divider, Settings. The page you're on has its icon in your colour on a
 * soft highlight, which glides to the next icon when you change page. The keyboard reaches the dock as one stop (the page you're on); the arrow
 * keys, Home and End move between icons. Unless Settings > Appearance says "Always show", the
 * dock hides to a small handle until you reach for it (`useDockReveal`).
 */
export function Dock({ active, search, inboxCount, answers, adds }: DockProps) {
  const dockRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const hasOrb = useSphereSettings().show !== 'off'
  const phone = useMediaQuery(PHONE)
  const [left, right] = SIDES[phone ? 'phone' : 'desktop']
  const items = hasOrb ? [...left, ...right] : [...DESTINATIONS, SETTINGS]
  const [menuOpen, setMenuOpen] = useState(false)
  const speaking = useVoicePhase() !== 'idle'
  const { shown, reveal, onFocus, onBlur } = useDockReveal(
    dockRef,
    hasOrb && (menuOpen || speaking),
  )
  // The highlight moves the moment you press, not when the next page has loaded and taken over.
  const [pressed, setPressed] = useState<DestinationId | null>(null)
  useEffect(() => {
    void active
    setPressed(null)
  }, [active])
  const shownActive = pressed ?? active
  const [pointed, setPointed] = useState<DestinationId | null>(null)
  const activeIndex = items.findIndex((item) => item.id === shownActive)
  // A page the dock has no tile for (it is in the orb's menu): the keyboard starts on the first.
  const [focusIndex, setFocusIndex] = useState(Math.max(0, activeIndex))
  useEffect(() => setFocusIndex(Math.max(0, activeIndex)), [activeIndex])

  // Which way it went last, for the badge's lag.
  const previous = useRef(activeIndex)
  const [swing, setSwing] = useState({ dir: 0, at: 0 })
  useEffect(() => {
    const dir = Math.sign(activeIndex - previous.current)
    previous.current = activeIndex
    if (dir !== 0) setSwing({ dir, at: performance.now() })
  }, [activeIndex])

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const next = nextDockIndex(event.key, focusIndex, items.length)
    if (next === null) return
    event.preventDefault()
    setFocusIndex(next)
    listRef.current?.querySelectorAll<HTMLElement>('[data-dock-link]')[next]?.focus()
  }

  const item = (destination: Destination) => {
    const index = items.indexOf(destination)
    return (
      <DockItem
        key={destination.id}
        destination={destination}
        current={destination.id === shownActive}
        onPress={() => setPressed(destination.id)}
        search={search}
        badge={questsBadge(destination, inboxCount + answers)}
        swing={swing}
        tabIndex={index === focusIndex ? 0 : -1}
        named={hasOrb && phone}
        pointed={destination.id === pointed}
        onPoint={() => setPointed(destination.id)}
        onFocusItem={() => {
          setFocusIndex(index)
          setPointed(destination.id)
        }}
      />
    )
  }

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
        inert={menuOpen}
        className={cn(
          'dock-slide fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2',
          shown ? 'opacity-100' : 'pointer-events-none translate-y-[calc(100%+1.5rem)] opacity-0',
          // The orb has left it: only its menu shows.
          menuOpen && 'opacity-0',
        )}
      >
        <Glass
          as="nav"
          aria-label="Primary"
          radius={22}
          onFocus={onFocus}
          onBlur={(event: FocusEvent<HTMLElement>) => {
            setPointed(null)
            onBlur(event)
          }}
          onPointerLeave={() => setPointed(null)}
          className="dock-pane relative rounded-[22px] p-1.5"
        >
          <ul ref={listRef} onKeyDown={onKeyDown} className="flex items-center gap-1">
            {hasOrb ? (
              <>
                {left.map(item)}
                {/* The orb's place. */}
                <li aria-hidden className="h-11 w-16 md:w-20" />
                {right.map(item)}
              </>
            ) : (
              <>
                {DESTINATIONS.map(item)}
                <li aria-hidden className="dock-divider mx-0.5 h-7 w-px" />
                {item(SETTINGS)}
              </>
            )}
          </ul>
        </Glass>
      </div>
      {hasOrb && (
        <DockOrb
          search={search}
          inboxCount={inboxCount}
          answers={answers}
          adds={adds}
          shown={shown}
          onOpenChange={setMenuOpen}
          onFocus={onFocus}
          onBlur={onBlur}
        />
      )}
    </>
  )
}
