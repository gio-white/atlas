import { ArrowLeft, X } from 'lucide-react'
import {
  AnimatePresence,
  animate,
  type MotionStyle,
  type MotionValue,
  motion,
  type Transition,
  useMotionValue,
  usePresence,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react'
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

import { FADE } from '@/lib/motion'
import {
  fixedSpans,
  levelSpans,
  type SliceAt,
  type Span,
  sliceOutline,
  type WheelSize,
} from '@/lib/orbWheel'
import { cn } from '@/lib/utils'

/** A slice and what it does: `items` opens a level inside it; `run` does it and closes the menu,
 * unless it `stays`. */
export type Choice = {
  id: string
  /** What it does, for a screen reader. */
  label: string
  /** The name on the slice, when shorter. */
  short?: string
  icon: ReactNode
  /** Its area's colour, `#rrggbb`. */
  tone: string
  /** How many are waiting. */
  count?: number
  /** Keeps its colour: the sound that plays. */
  lit?: boolean
  stays?: boolean
  run?: () => void
  items?: Choice[]
}

/** How the last change of level went: in from `from` (1 is its place, less is nearer the orb),
 * the level before it out to `to`, and the chosen slice into the orb. */
export type Flow = { from: number; to: number; chosen: string | null }

const LEVEL: Transition = { type: 'spring', stiffness: 210, damping: 24 }
const TURN = { stiffness: 230, damping: 27 }
const SWELL = { stiffness: 300, damping: 28 }

const BACK: Choice = { id: 'back', label: 'Back', icon: <ArrowLeft />, tone: '#c9cad1' }
const CLOSE: Choice = { id: 'close', label: 'Close', icon: <X />, tone: '#ff9d96' }

/** How far the glass, and the glow of a section, run past the place that answers. */
const GLASS_REACH = 1.75
const GLOW_REACH = 1.5
type Stops = readonly (readonly [offset: number, opacity: number])[]
/** Both fade to nothing on their way out, so nothing has a rim. */
const GLASS: Stops = [
  [0.1, 0.4],
  [0.3, 1],
  [0.48, 0.84],
  [0.66, 0.42],
  [0.84, 0.12],
  [1, 0],
]
const GLOW: Stops = [
  [0.2, 0.5],
  [0.36, 1],
  [0.52, 0.8],
  [0.72, 0.32],
  [0.88, 0.08],
  [1, 0],
]
/** The glow under a section you point at: a hint of its colour. */
const GLOW_STRENGTH = 0.34
const fadeId = (name: string) => `orb-fade-${name.replace('#', '')}`

type Moving = {
  /** 0 inside the orb … 1 open. */
  grow: MotionValue<number>
  /** The layer the slices are drawn on, under every name. */
  layer: SVGGElement | null
  size: WheelSize
}

/**
 * The orb's menu: one pane of glass around it with no rim and no lines, which fades into the page
 * (docs/domain/home.md). Every section of it can be pressed anywhere; under the pointer its icon
 * becomes a button in its colour, a faint glow of it fills the section, and the others make room.
 * Which section a pointer is on, and what a press does, is decided by `DockOrb`; the keyboard and screen
 * readers use the buttons. Everything moves on springs and motion values.
 */
export function OrbWheel({
  name,
  choices,
  path,
  hot,
  size,
  grow,
  flow,
  tones,
  byKeyboard,
  onHot,
  onUse,
  onEscape,
  onLeave,
}: {
  /** The level's name, for a screen reader. */
  name: string
  choices: Choice[]
  /** The areas you are inside, from the first level. */
  path: readonly string[]
  hot: SliceAt | null
  size: WheelSize
  grow: MotionValue<number>
  flow: RefObject<Flow>
  /** Every colour a slice can take. */
  tones: readonly string[]
  /** Opened with the keyboard, so each level's first slice takes the focus. */
  byKeyboard: boolean
  onHot: (slice: SliceAt | null) => void
  onUse: (slice: SliceAt) => void
  /** Escape: one step back. */
  onEscape: () => void
  /** Tab: out of the menu. */
  onLeave: () => void
}) {
  const [layer, setLayer] = useState<SVGGElement | null>(null)
  const moving: Moving = { grow, layer, size }
  const inside = path.length > 0
  const fixed = fixedSpans(inside)
  const shown = useTransform(grow, (value) => Math.min(1, Math.max(0, value * value)))
  const spread = useTransform(() => size.outer * GLASS_REACH * Math.max(0, grow.get()))
  const fills: [id: string, colour: string, reach: number, stops: Stops][] = [
    ['back', 'var(--orb-back)', GLOW_REACH, GLOW],
    ['close', 'var(--orb-close)', GLOW_REACH, GLOW],
    ...tones.map(
      (tone) => [tone, tone, GLOW_REACH, GLOW] satisfies [string, string, number, Stops],
    ),
  ]
  const room = size.outer * 1.9

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // A level that is folding away is still there for a moment, but out of reach.
    const slices = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[data-here] button'),
      ...event.currentTarget.querySelectorAll<HTMLElement>('[data-fixed]'),
    ]
    const index = slices.indexOf(document.activeElement as HTMLElement)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step !== undefined) slices[(index + step + slices.length) % slices.length]?.focus()
    else if (event.key === 'Home') slices[0]?.focus()
    else if (event.key === 'End') slices[slices.length - 1]?.focus()
    else if (event.key === 'Escape') onEscape()
    else if (event.key === 'Tab') return onLeave()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      role="menu"
      aria-label={name}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="orb-wheel pointer-events-none absolute top-0 left-0 outline-none"
    >
      <svg
        aria-hidden="true"
        className="absolute"
        style={{ left: -room, top: -room, width: room * 2, height: room * 2 }}
        viewBox={`${-room} ${-room} ${room * 2} ${room * 2}`}
      >
        <defs>
          <radialGradient id={fadeId('glass')}>
            {GLASS.map(([offset, opacity]) => (
              <stop
                key={offset}
                offset={offset}
                style={{ stopColor: 'var(--orb-glass)', stopOpacity: opacity }}
              />
            ))}
          </radialGradient>
          {fills.map(([id, colour, reach, stops]) => (
            <radialGradient
              key={id}
              id={fadeId(id)}
              gradientUnits="userSpaceOnUse"
              cx="0"
              cy="0"
              r={size.outer * reach}
            >
              {stops.map(([offset, opacity]) => (
                <stop
                  key={offset}
                  offset={offset}
                  style={{ stopColor: colour, stopOpacity: opacity }}
                />
              ))}
            </radialGradient>
          ))}
        </defs>
        <motion.circle r={spread} style={{ opacity: shown }} fill={`url(#${fadeId('glass')})`} />
        <g ref={setLayer} className="orb-glows" />
      </svg>
      <AnimatePresence initial={false}>
        <Level
          key={path.join('/')}
          choices={choices}
          hot={typeof hot === 'number' ? hot : null}
          moving={moving}
          shown={shown}
          flow={flow}
          focuses={byKeyboard}
          onHot={onHot}
          onUse={onUse}
        />
      </AnimatePresence>
      {(['close', 'back'] as const).map((id) => (
        <Slice
          key={id}
          choice={id === 'close' ? CLOSE : BACK}
          rest={id}
          span={fixed[id]}
          hot={hot === id}
          moving={moving}
          out={grow}
          opacity={shown}
          hidden={id === 'back' && !inside}
          onFocus={() => onHot(id)}
          onUse={() => onUse(id)}
        />
      ))}
    </div>
  )
}

/** One level's slices. It comes from the orb, or back in from outside, and leaves the other way. */
function Level({
  choices,
  hot,
  moving,
  shown,
  flow,
  focuses,
  onHot,
  onUse,
}: {
  choices: Choice[]
  hot: number | null
  moving: Moving
  shown: MotionValue<number>
  flow: RefObject<Flow>
  focuses: boolean
  onHot: (slice: SliceAt | null) => void
  onUse: (slice: SliceAt) => void
}) {
  const reduced = useReducedMotion() === true
  const [present, remove] = usePresence()
  const [first] = useState(() => flow.current.from)
  const place = useMotionValue(reduced ? 1 : first)
  const fade = useMotionValue(first === 1 ? 1 : 0)
  const list = useRef<HTMLDivElement>(null)
  // Read when it leaves: the slice you chose runs into the orb, the others fold past it.
  const chosen = present ? null : flow.current.chosen

  useEffect(() => {
    const to = present || reduced ? 1 : flow.current.to
    const moves = animate(place, to, reduced ? FADE : LEVEL)
    const fades = animate(fade, present ? 1 : 0, {
      duration: 0.22,
      ease: 'easeOut',
      onComplete: () => !present && remove?.(),
    })
    return () => {
      moves.stop()
      fades.stop()
    }
  }, [present, remove, reduced, place, fade, flow])

  useEffect(() => {
    // Gone back to before it had folded away, it is the same level again.
    if (focuses && present) list.current?.querySelector<HTMLElement>('button')?.focus()
  }, [focuses, present])

  const out = useTransform(() => place.get() * moving.grow.get())
  const opacity = useTransform(() => fade.get() * shown.get())
  const spans = levelSpans(choices.length, hot)
  return (
    <div ref={list} data-here={present || undefined} aria-hidden={!present}>
      {choices.map((choice, index) => (
        <Slice
          key={choice.id}
          choice={choice}
          span={spans[index]}
          hot={hot === index || chosen === choice.id}
          into={chosen === choice.id}
          moving={moving}
          out={out}
          opacity={opacity}
          onFocus={() => onHot(index)}
          onUse={() => present && onUse(index)}
        />
      ))}
    </div>
  )
}

function Slice({
  choice,
  rest = null,
  span,
  hot,
  into = false,
  moving: { grow, layer, size },
  out,
  opacity,
  hidden = false,
  onFocus,
  onUse,
}: {
  choice: Choice
  /** Back and Close: their colour while nothing points at them. */
  rest?: 'back' | 'close' | null
  span: Span
  hot: boolean
  /** Chosen: it runs into the orb. */
  into?: boolean
  moving: Moving
  /** 0 inside the orb … 1 at its place. */
  out: MotionValue<number>
  opacity: MotionValue<number>
  hidden?: boolean
  onFocus: () => void
  onUse: () => void
}) {
  const reduced = useReducedMotion() === true
  const [start, end] = span
  const from = useSpring(start, TURN)
  const to = useSpring(end, TURN)
  const heat = useSpring(0, SWELL)
  const pull = useMotionValue(1)
  useEffect(() => {
    if (reduced) {
      from.jump(start)
      to.jump(end)
    } else {
      from.set(start)
      to.set(end)
    }
  }, [start, end, from, to, reduced])
  useEffect(() => heat.set(hot ? 1 : 0), [hot, heat])
  useEffect(() => {
    if (into && !reduced) animate(pull, 0.1, LEVEL)
    else pull.jump(1)
  }, [into, pull, reduced])

  const placed = () => Math.max(0.05, into ? pull.get() * grow.get() : out.get())
  const warmth = useTransform(heat, (value) => Math.min(1, Math.max(0, value)))
  const outline = useTransform(() => {
    const place = placed()
    const span: Span = [from.get(), to.get()]
    return sliceOutline(size.inner * 0.8 * place, size.outer * GLOW_REACH * place, span)
  })
  const bead = useTransform(warmth, (value) => (reduced ? 1 : 0.7 + value * 0.3))
  const glow = useTransform(() => {
    return opacity.get() * GLOW_STRENGTH * Math.max(warmth.get(), choice.lit ? 0.6 : 0)
  })
  const transform = useTransform(() => {
    const place = placed()
    const angle = (from.get() + to.get()) / 2
    const away = (size.inner + (size.outer - size.inner) * 0.54) * place
    const x = (Math.cos(angle) * away).toFixed(2)
    const y = (Math.sin(angle) * away).toFixed(2)
    const scale = Math.min(place, 1) * (reduced ? 1 : 1 + heat.get() * 0.12)
    return `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale.toFixed(4)})`
  })
  return (
    <>
      {layer !== null &&
        createPortal(
          <>
            {rest !== null && (
              <motion.path d={outline} style={{ opacity }} fill={`url(#${fadeId(rest)})`} />
            )}
            <motion.path
              d={outline}
              style={{ opacity: glow }}
              fill={`url(#${fadeId(choice.tone)})`}
            />
          </>,
          layer,
        )}
      <motion.button
        type="button"
        role="menuitem"
        tabIndex={-1}
        hidden={hidden}
        aria-label={choice.count ? `${choice.label}, ${choice.count}` : choice.label}
        aria-haspopup={choice.items === undefined ? undefined : 'menu'}
        data-fixed={(rest !== null && !hidden) || undefined}
        data-hot={hot || undefined}
        data-lit={choice.lit || undefined}
        onFocus={onFocus}
        onClick={(event) => event.detail === 0 && onUse()}
        style={{ transform, opacity, '--tone': choice.tone } as MotionStyle}
        className={cn(
          'orb-slice absolute top-0 left-0 grid justify-items-center gap-1 whitespace-nowrap outline-none',
          hidden && 'hidden',
        )}
      >
        <span className="orb-slice-icon relative grid size-[46px] place-items-center md:size-16">
          <motion.span
            aria-hidden
            className="orb-slice-bead"
            style={{ opacity: warmth, scale: bead }}
          />
          <span className="relative size-[26px] md:size-9 [&>svg]:size-full">{choice.icon}</span>
          {choice.count !== undefined && choice.count > 0 && (
            <span aria-hidden className="absolute bottom-[60%] left-[58%]">
              <span className="bead flex h-[19px] min-w-[19px] items-center justify-center rounded-full px-1 text-2xs leading-none">
                {choice.count}
              </span>
            </span>
          )}
        </span>
        <span aria-hidden className="text-xs leading-tight font-medium md:text-base">
          {choice.short ?? choice.label}
        </span>
      </motion.button>
    </>
  )
}
