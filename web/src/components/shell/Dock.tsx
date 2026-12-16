import {
  ChartColumn,
  House,
  Library,
  type LucideIcon,
  Map as MapIcon,
  Repeat,
  Settings,
} from 'lucide-react'
import {
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router-dom'

import { Glass } from '@/components/glass/Glass'
import { dockScale, nearDock, useDockMode } from '@/lib/dock'
import { DESTINATIONS, type Destination, type DestinationId, SETTINGS } from '@/lib/nav'
import { cn } from '@/lib/utils'

// None of these is a quest level icon (compass, flag, diamond, bookmark, scroll).
const ICONS: Record<DestinationId, LucideIcon> = {
  home: House,
  quests: MapIcon,
  habits: Repeat,
  stats: ChartColumn,
  library: Library,
  settings: Settings,
}

/** How long the dock stays after the pointer leaves it, and after Atlas opens. */
const HIDE_DELAY_MS = 700
const FIRST_LOOK_MS = 1800
/** The pane's corner radius on wide screens (48px tiles, 8px padding: 48 × 0.225 + 8), for the
 * refraction map; `squircle-shell` draws the corner itself. */
const DOCK_RADIUS = 19

type DockProps = {
  active: DestinationId
  /** The query string to carry (the "As of" date), without the leading `?`. */
  search: string
  inboxCount: number
}

function inboxBadge(destination: Destination, inboxCount: number): number | null {
  return destination.id === 'quests' && inboxCount > 0 ? inboxCount : null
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

/** How quickly a tile follows the pointer: the time constant of the spring, in milliseconds. */
const MAGNIFY_LAG_MS = 55

type Tile = { el: HTMLElement; centre: number; scale: number }

/**
 * Hover magnification: the icon under the pointer grows and its neighbours a little less, from
 * their bottom edge, as in a desktop dock. Each tile eases toward its target scale on a spring
 * stepped once per frame (frame-rate independent), and the loop stops once every tile has
 * settled. Centres are measured once when the pointer enters (`offsetLeft`, which transforms do
 * not shift), so moving the pointer never reads layout. Only transforms change, so nothing
 * around moves. Off with reduced motion.
 */
function useMagnify() {
  const listRef = useRef<HTMLUListElement>(null)
  const tiles = useRef<Tile[]>([])
  const pointer = useRef<number | null>(null)
  const listLeft = useRef(0)
  const frame = useRef(0)
  const last = useRef(0)

  const tick = useCallback((now: number) => {
    const dt = last.current === 0 ? 16 : Math.min(48, now - last.current)
    last.current = now
    const follow = 1 - Math.exp(-dt / MAGNIFY_LAG_MS)
    const x = pointer.current
    let moving = false
    for (const tile of tiles.current) {
      const target = x === null ? 1 : dockScale(x - tile.centre)
      const next = tile.scale + (target - tile.scale) * follow
      tile.scale = Math.abs(target - next) < 0.0015 ? target : next
      if (tile.scale !== target) moving = true
      tile.el.style.transform = tile.scale === 1 ? '' : `scale(${tile.scale.toFixed(4)})`
    }
    if (moving) frame.current = requestAnimationFrame(tick)
    else {
      frame.current = 0
      last.current = 0
    }
  }, [])

  const kick = useCallback(() => {
    if (frame.current === 0) frame.current = requestAnimationFrame(tick)
  }, [tick])

  const measure = (list: HTMLUListElement) => {
    listLeft.current = list.getBoundingClientRect().left
    const known = new Map(tiles.current.map((tile) => [tile.el, tile.scale]))
    tiles.current = Array.from(list.querySelectorAll<HTMLElement>('[data-dock-item]')).map(
      (item) => {
        const el = item.querySelector<HTMLElement>('.dock-tile') ?? item
        return { el, centre: item.offsetLeft + item.offsetWidth / 2, scale: known.get(el) ?? 1 }
      },
    )
  }

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

  const onPointerEnter = (event: ReactPointerEvent<HTMLUListElement>) => {
    if (event.pointerType !== 'mouse' || reduced()) return
    measure(event.currentTarget)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLUListElement>) => {
    if (event.pointerType !== 'mouse' || reduced()) return
    if (tiles.current.length === 0) measure(event.currentTarget)
    pointer.current = event.clientX - listLeft.current
    kick()
  }
  const onPointerLeave = () => {
    pointer.current = null
    kick()
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return { listRef, onPointerEnter, onPointerMove, onPointerLeave }
}

/** The Inbox count on the Quests icon. */
function Badge({ count }: { count: number }) {
  return (
    <span
      aria-hidden
      className="absolute -top-1 -right-1 min-w-4 rounded-full bg-accent-strong px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white tabular-nums shadow-sm"
    >
      {count}
    </span>
  )
}

/**
 * One destination in the dock: an icon tile with rounded square corners (`squircle`), its name
 * in a small label above it while you point at it, and its accessible name for screen readers.
 */
function DockItem({
  destination,
  active,
  search,
  inboxCount,
}: DockProps & { destination: Destination }) {
  const Icon = ICONS[destination.id]
  const current = active === destination.id
  const badge = inboxBadge(destination, inboxCount)
  return (
    <li data-dock-item className="dock-item group relative">
      <span
        aria-hidden
        className="dock-label pointer-events-none absolute bottom-full left-1/2 mb-6 -translate-x-1/2 rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap text-ink opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100"
      >
        {destination.label}
      </span>
      <Link
        to={{ pathname: destination.to, search }}
        aria-current={current ? 'page' : undefined}
        className={cn(
          'dock-tile glass-item squircle relative flex items-center justify-center focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
          current ? 'text-accent' : 'text-muted hover:text-ink',
        )}
      >
        <Icon className="size-5 md:size-[22px]" strokeWidth={current ? 2.25 : 2} aria-hidden />
        {badge !== null && <Badge count={badge} />}
        <span className="sr-only">
          {destination.label}
          {badge !== null && <>, {badge} in your Inbox to sort</>}
        </span>
      </Link>
    </li>
  )
}

/**
 * The navigation dock: a liquid glass pane at the bottom centre, over the page, holding the five
 * destinations and, past a divider, Settings. Pointing at an icon magnifies it and its
 * neighbours and names it. Unless Settings > Appearance says "Always show", the dock hides to a
 * small handle until you reach for it (`useDockReveal`). The same dock serves phones, where
 * nothing hovers, so it neither magnifies nor names on hover there.
 */
export function Dock(props: DockProps) {
  const dockRef = useRef<HTMLDivElement>(null)
  const { shown, reveal, onFocus, onBlur } = useDockReveal(dockRef)
  const magnify = useMagnify()
  const bottom = 'bottom-[calc(0.75rem+env(safe-area-inset-bottom))]'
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
          'dock-slide fixed left-1/2 z-30 -translate-x-1/2',
          bottom,
          shown ? 'opacity-100' : 'pointer-events-none translate-y-[calc(100%+1.5rem)] opacity-0',
        )}
      >
        <Glass
          as="nav"
          aria-label="Primary"
          radius={DOCK_RADIUS}
          onFocus={onFocus}
          onBlur={onBlur}
          className="squircle-shell relative [--pad:0.375rem] [--tile:2.75rem] md:[--pad:0.5rem] md:[--tile:3rem]"
        >
          <ul
            ref={magnify.listRef}
            onPointerEnter={magnify.onPointerEnter}
            onPointerMove={magnify.onPointerMove}
            onPointerLeave={magnify.onPointerLeave}
            className="relative flex items-end gap-1.5 md:gap-3.5"
          >
            {DESTINATIONS.map((destination) => (
              <DockItem key={destination.id} destination={destination} {...props} />
            ))}
            <li aria-hidden className="mx-0.5 h-8 w-px self-center bg-line md:mx-0" />
            <DockItem destination={SETTINGS} {...props} />
          </ul>
        </Glass>
      </div>
    </>
  )
}
