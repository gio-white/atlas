import {
  animate,
  type MotionValue,
  motion,
  type Transition,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react'
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { FADE } from '@/lib/motion'
import {
  nearestTile,
  type RailLayout,
  railEdge,
  railFade,
  railGlass,
  railHub,
  railOutline,
  railPlace,
  railPoint,
  rise,
  swell,
  swellAt,
} from '@/lib/orbRail'
import { cn } from '@/lib/utils'

export type RailItem = {
  id: string
  /** What it does, beside the tile and for a screen reader. */
  label: string
  /** One word, under the icon on a touch screen. */
  short: string
  icon: ReactNode
  /** How many are waiting. */
  count?: number
  /** In your colour: the page you're on, the sound that plays. */
  lit?: boolean
}

/** Opening: quick off the orb, with a breath of overshoot. */
const OPEN: Transition = { type: 'spring', stiffness: 330, damping: 27, mass: 0.9 }
const CLOSE: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 44,
  mass: 0.8,
  restDelta: 0.01,
  restSpeed: 0.2,
}
/** The swell runs along the glass from tile to tile, and rises and settles softly. */
const FOLLOW = { stiffness: 420, damping: 36, mass: 0.7 }
const SWELL = { stiffness: 300, damping: 28, mass: 0.7 }
/** Released this close to the orb, a press was on the orb itself. */
const ORB_REACH = 52

type Moving = {
  /** 0 folded into the orb … 1 open. */
  open: MotionValue<number>
  /** 0 … 1 while the pointer or the keyboard is on the rail. */
  near: MotionValue<number>
  /** The pointer's place along the rail. */
  at: MotionValue<number>
  middle: MotionValue<number>
  radius: MotionValue<number>
  /** The rail's length against the one its tiles need: not 1 while one set of tiles gives way to
   * another. */
  stretch: MotionValue<number>
  /** 0 … 1 as a new set of tiles comes in. */
  fresh: MotionValue<number>
}

/** Where a place on the rail is drawn now. */
function drawn(moving: Moving, place: number, layout: RailLayout, grows: boolean) {
  const near = grows ? moving.near.get() : 0
  const rest = place * moving.stretch.get()
  const { scale, shift } = swell(rest - moving.at.get(), layout.pitch)
  return { along: rest + shift * near, scale: 1 + (scale - 1) * near }
}

/** A place on the rail as it bends now, from the orb's middle. */
function fromOrb(moving: Moving, layout: RailLayout, out: number, angle: number) {
  const hub = railHub(layout, moving.radius.get())
  const { x, y } = railPoint(out, angle)
  return { x: hub.x + x - layout.centre.x, y: hub.y + y - layout.centre.y }
}

/**
 * The orb's tools on a curved rail that passes it (docs/domain/home.md).
 * Tiles grow as the pointer comes near and make room for each other, as in the Dock on a Mac. It
 * works in one movement or two: hold, slide and let go, or open it and press. The pointer needs
 * only be near a tile. All of it runs on motion values; React renders when the tile you are on
 * changes.
 */
export function OrbRail({
  name,
  items,
  layout,
  shown,
  touch,
  byKeyboard,
  onUse,
  onBack,
  onClose,
  onClosed,
}: {
  /** Names the set of tiles; a new name brings in new ones. */
  name: string
  items: RailItem[]
  layout: RailLayout
  shown: boolean
  touch: boolean
  /** Opened with the keyboard, so its first tile takes the focus. */
  byKeyboard: boolean
  onUse: (id: string) => void
  /** Escape: one step back. */
  onBack: () => void
  onClose: () => void
  /** It has folded away. */
  onClosed: () => void
}) {
  const reduced = useReducedMotion() === true
  const grows = !reduced
  const [picked, setPicked] = useState<number | null>(null)
  const pickedRef = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const open = useMotionValue(0)
  const fresh = useMotionValue(1)
  const middle = useMotionValue(layout.middle)
  const radius = useMotionValue(layout.radius)
  const stretch = useMotionValue(1)
  const at = useSpring(0, FOLLOW)
  const near = useSpring(0, SWELL)
  const lightAt = useSpring(0, FOLLOW)
  const moving: Moving = { open, near, at, middle, radius, stretch, fresh }

  const pick = useCallback(
    (index: number | null, place: number | null) => {
      if (index === null || place === null) near.set(0)
      else {
        // Coming onto the rail it swells where you are, not on its way from where you left.
        const tile = layout.places[index]
        const held = swellAt(place, tile)
        if (near.get() < 0.05) {
          at.jump(held)
          lightAt.jump(tile)
        }
        at.set(held)
        lightAt.set(tile)
        near.set(1)
      }
      if (index === pickedRef.current) return
      // A tick under the finger as it passes from tile to tile, where the phone can.
      if (touch && index !== null) navigator.vibrate?.(5)
      pickedRef.current = index
      setPicked(index)
    },
    [at, lightAt, near, layout, touch],
  )

  useEffect(() => {
    if (!shown) pick(null, null)
    const controls = animate(open, shown ? 1 : 0, {
      ...(reduced ? FADE : shown ? OPEN : CLOSE),
      onComplete: () => !shown && onClosed(),
    })
    return () => controls.stop()
  }, [shown, reduced, open, onClosed, pick])

  // Another set of tiles, or the window changed: the rail grows or shrinks to fit, from where it is.
  const before = useRef({ name, end: layout.end })
  useLayoutEffect(() => {
    const was = before.current
    const { end } = layout
    before.current = { name, end }
    if (was.name === name) {
      middle.jump(layout.middle)
      radius.jump(layout.radius)
      return
    }
    pick(null, null)
    if (reduced) {
      middle.jump(layout.middle)
      radius.jump(layout.radius)
    } else {
      if (end > 0) stretch.jump((was.end * stretch.get()) / end)
      animate(stretch, 1, OPEN)
      animate(middle, layout.middle, OPEN)
      animate(radius, layout.radius, OPEN)
    }
    fresh.jump(0)
    animate(fresh, 1, { duration: 0.24, ease: 'easeOut' })
  }, [name, layout, middle, radius, stretch, fresh, reduced, pick])

  // The keyboard starts on the first tile, and stays on the rail when its tiles change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of tiles takes the focus
  useEffect(() => {
    if (shown && byKeyboard) listRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [shown, byKeyboard, name])

  // The whole screen is the rail's while it is open, also for a press that began on the orb.
  useEffect(() => {
    if (!shown) return
    const placeOf = (event: PointerEvent) =>
      railPlace({ x: event.clientX, y: event.clientY }, layout)
    const onMove = (event: PointerEvent) => {
      const place = placeOf(event)
      pick(place === null ? null : nearestTile(place, layout), place)
    }
    const onUp = (event: PointerEvent) => {
      if (event.button > 0) return
      const place = placeOf(event)
      if (place !== null) {
        onUse(items[nearestTile(place, layout)].id)
        // A finger that lifts is nowhere; a mouse still is.
        if (event.pointerType !== 'mouse') pick(null, null)
      } else if (
        Math.hypot(event.clientX - layout.centre.x, event.clientY - layout.centre.y) > ORB_REACH
      )
        onClose()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerdown', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [shown, layout, items, pick, onUse, onClose])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('button')]
    const index = tiles.indexOf(document.activeElement as HTMLElement)
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    const next =
      step !== undefined
        ? (index + step + tiles.length) % tiles.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tiles.length - 1
            : null
    if (next !== null) tiles[next].focus()
    else if (event.key === 'Escape') onBack()
    else if (event.key === 'Tab') onClose()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const { box, centre } = layout
  const hub = () => {
    const { x, y } = railHub(layout, radius.get())
    return { x: x - box.x, y: y - box.y }
  }
  const outline = useTransform(() =>
    railOutline(
      layout,
      {
        radius: radius.get(),
        turn: middle.get(),
        hub: hub(),
      },
      (place) => {
        const { along, scale } = drawn(moving, place, layout, grows)
        return { along: along * Math.min(1.05, open.get()), scale }
      },
    ),
  )
  const bend = () => ({
    radius: radius.get(),
    turn: middle.get(),
    hub: hub(),
    open: Math.max(0.02, Math.min(1.05, open.get()) * Math.min(1.2, stretch.get())),
  })
  const fade = useTransform(() => railFade(layout, bend()))
  const glass = useTransform(() =>
    railGlass(layout, bend(), drawn(moving, at.get() / stretch.get(), layout, grows)),
  )
  const bandScale = useTransform(() => 0.55 + 0.45 * open.get())
  const bandOpacity = useTransform(() => Math.min(1, open.get() * 1.6))

  // Both layers grow out of the orb.
  const boxed = {
    left: box.x - centre.x,
    top: box.y - centre.y,
    width: box.width,
    height: box.height,
    originX: `${centre.x - box.x}px`,
    originY: `${centre.y - box.y}px`,
  }

  return (
    <div className="absolute size-0">
      {/* Two layers of one shape: the page blurred behind it, and a tint whose edge is soft. Each
          fades by itself: under a fading parent the glass could not blur the page. */}
      <motion.div
        aria-hidden
        className="orb-rail absolute"
        style={{ ...boxed, maskImage: glass, scale: bandScale, opacity: bandOpacity }}
      />
      <motion.div
        aria-hidden
        className="absolute"
        style={{ ...boxed, maskImage: fade, scale: bandScale, opacity: bandOpacity }}
      >
        <svg className="orb-rail-tint size-full overflow-visible" aria-hidden="true">
          <motion.path d={outline} />
        </svg>
      </motion.div>
      <Light place={lightAt} moving={moving} layout={layout} grows={grows} />
      <div
        ref={listRef}
        role="menu"
        aria-label={name}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) near.set(0)
        }}
        className="absolute top-0 left-0 outline-none"
      >
        {items.map((item, index) => (
          <Tile
            key={`${name}-${item.id}`}
            item={item}
            place={layout.places[index]}
            layout={layout}
            moving={moving}
            grows={grows}
            named={touch}
            picked={picked === index}
            onFocus={() => pick(index, layout.places[index])}
            onUse={() => onUse(item.id)}
          />
        ))}
      </div>
      {/* On a touch screen each tile carries its own name, which grows with it. */}
      {!touch && (
        <Name
          text={picked === null ? null : (items[picked]?.label ?? null)}
          place={lightAt}
          moving={moving}
          layout={layout}
          grows={grows}
        />
      )}
    </div>
  )
}

/** The transform that puts something `out` from the rail's line at a place on it. */
function useOnRail(
  moving: Moving,
  place: () => number,
  layout: RailLayout,
  grows: boolean,
): MotionValue<string> {
  return useTransform(() => {
    const { along, scale } = drawn(moving, place(), layout, grows)
    const open = moving.open.get()
    const bend = moving.radius.get()
    const angle = moving.middle.get() + (along * open) / bend
    const on = fromOrb(moving, layout, bend + rise(layout.tile, scale), angle)
    // Folded, it is most of the way back in the orb.
    const x = on.x * (0.3 + 0.7 * open)
    const y = on.y * (0.3 + 0.7 * open)
    const size = scale * (0.4 + 0.6 * open) * (0.86 + 0.14 * moving.fresh.get())
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${size.toFixed(4)})`
  })
}

function Tile({
  item,
  place,
  layout,
  moving,
  grows,
  named,
  picked,
  onFocus,
  onUse,
}: {
  item: RailItem
  place: number
  layout: RailLayout
  moving: Moving
  grows: boolean
  named: boolean
  picked: boolean
  onFocus: () => void
  onUse: () => void
}) {
  const transform = useOnRail(moving, () => place, layout, grows)
  const opacity = useTransform(
    () => Math.max(0, Math.min(1, (moving.open.get() - 0.15) * 1.8)) * moving.fresh.get(),
  )
  const { tile } = layout
  return (
    <motion.button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-label={item.count ? `${item.label}, ${item.count}` : item.label}
      data-lit={item.lit || undefined}
      data-picked={picked || undefined}
      // A press must not take the focus, and what it does is decided where it ends (`OrbRail`).
      onPointerDown={(event) => event.preventDefault()}
      onFocus={onFocus}
      onClick={(event) => event.detail === 0 && onUse()}
      style={{ transform, opacity, width: tile, height: tile, margin: -tile / 2 }}
      className="orb-tile absolute flex touch-none flex-col items-center justify-center gap-0.5 rounded-2xl outline-none select-none"
    >
      <motion.span
        initial={false}
        animate={picked && grows ? 'play' : 'rest'}
        className="flex size-[21px] [&_svg]:size-full"
      >
        {item.icon}
      </motion.span>
      {named && (
        <span aria-hidden className="text-2xs leading-none font-medium">
          {item.short}
        </span>
      )}
      {item.count !== undefined && item.count > 0 && (
        <span aria-hidden className="absolute -top-1 -right-1">
          <span className="bead flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-2xs leading-none">
            {item.count}
          </span>
        </span>
      )}
    </motion.button>
  )
}

/** The soft highlight that glides to the tile you are on. */
function Light({
  place,
  moving,
  layout,
  grows,
}: {
  place: MotionValue<number>
  moving: Moving
  layout: RailLayout
  grows: boolean
}) {
  const transform = useOnRail(moving, () => place.get(), layout, grows)
  const { tile } = layout
  return (
    <motion.span
      aria-hidden
      style={{ transform, opacity: moving.near, width: tile, height: tile, margin: -tile / 2 }}
      className="orb-light pointer-events-none absolute top-0 left-0 rounded-2xl"
    />
  )
}

/** The name of the tile you are on, just outside the rail and always inside the screen. */
function Name({
  text,
  place,
  moving,
  layout,
  grows,
}: {
  text: string | null
  place: MotionValue<number>
  moving: Moving
  layout: RailLayout
  grows: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const last = useRef(text)
  if (text !== null) last.current = text
  const words = last.current
  const size = useMotionValue({ width: 0, height: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again for each name
  useLayoutEffect(() => {
    const { offsetWidth: width = 0, offsetHeight: height = 0 } = ref.current ?? {}
    size.set({ width, height })
  }, [words, size])
  const transform = useTransform(() => {
    const { along, scale } = drawn(moving, place.get(), layout, grows)
    const radius = moving.radius.get()
    const angle = moving.middle.get() + along / radius
    const { width, height } = size.get()
    const out = fromOrb(moving, layout, railEdge(layout, radius, scale) + 8, angle)
    const { centre } = layout
    const x = out.x + (Math.cos(angle) * width) / 2
    const y = out.y + (Math.sin(angle) * height) / 2
    const room = document.documentElement.clientWidth - width / 2 - 8
    const kept = Math.max(width / 2 + 8, Math.min(room, centre.x + x)) - centre.x
    return `translate(${(kept - width / 2).toFixed(1)}px, ${(y - height / 2).toFixed(1)}px)`
  })
  return (
    <motion.span
      ref={ref}
      aria-hidden
      style={{ transform, opacity: moving.near }}
      className={cn(
        'orb-name pointer-events-none absolute top-0 left-0 w-max max-w-52 truncate rounded-full px-3 py-1.5 text-xs font-medium',
        words === null && 'invisible',
      )}
    >
      {words}
    </motion.span>
  )
}
