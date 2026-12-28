import { ArrowLeft, X } from 'lucide-react'
import {
  AnimatePresence,
  type MotionValue,
  motion,
  type Transition,
  useIsPresent,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from 'react'

import { FADE } from '@/lib/motion'
import { fixedSpans, levelSpans, type SliceAt, type Span, type WheelSize } from '@/lib/orbWheel'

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

const LEVEL: Transition = { type: 'spring', stiffness: 560, damping: 42 }

const BACK: Choice = { id: 'back', label: 'Back', icon: <ArrowLeft />, tone: '#a4a6b2' }
const CLOSE: Choice = { id: 'close', label: 'Close', icon: <X />, tone: '#f8766e' }

/** The glass runs this far past the place that answers, and fades to nothing on the way. */
const GLASS_REACH = 1.75
/** A section's glow, across, against the circle's radius. */
const GLOW_ACROSS = 1.15

/**
 * The orb's menu: one pane of glass around it with no rim and no lines, which fades into the page
 * (docs/domain/home.md). Every section of it can be pressed anywhere; under the pointer a soft
 * glow in its colour fills it, and the others make room. Which section a pointer is on, and what a
 * press does, is decided by `DockOrb`; the keyboard and screen readers use the buttons.
 *
 * It has to keep up with a finger on any computer, so nothing here is drawn again while it moves:
 * every part is a picture the graphics card slides, scales and fades (`transform` and `opacity`
 * only). No live blur, no shape that changes.
 */
export function OrbWheel({
  name,
  choices,
  path,
  hot,
  size,
  grow,
  flow,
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
  /** 0 inside the orb … 1 open. */
  grow: MotionValue<number>
  flow: RefObject<Flow>
  /** Opened with the keyboard, so each level's first slice takes the focus. */
  byKeyboard: boolean
  onHot: (slice: SliceAt | null) => void
  onUse: (slice: SliceAt) => void
  /** Escape: one step back. */
  onEscape: () => void
  /** Tab: out of the menu. */
  onLeave: () => void
}) {
  const inside = path.length > 0
  const fixed = fixedSpans(inside)
  const scale = useTransform(grow, (value) => Math.max(0.05, value))
  const opacity = useTransform(grow, (value) => Math.min(1, Math.max(0, value * value)))
  const reach = size.outer * GLASS_REACH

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
    <motion.div
      role="menu"
      aria-label={name}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={{ scale, opacity }}
      className="pointer-events-none absolute top-0 left-0 size-0 outline-none will-change-transform"
    >
      <div
        aria-hidden
        className="orb-glass"
        style={{ width: reach * 2, height: reach * 2, margin: -reach }}
      />
      {(['close', 'back'] as const).map((id) => (
        <Slice
          key={id}
          choice={id === 'close' ? CLOSE : BACK}
          fixed={id}
          span={fixed[id]}
          hot={hot === id}
          size={size}
          hidden={id === 'back' && !inside}
          onFocus={() => onHot(id)}
          onUse={() => onUse(id)}
        />
      ))}
      <AnimatePresence initial={false}>
        <Level
          key={path.join('/')}
          choices={choices}
          hot={typeof hot === 'number' ? hot : null}
          size={size}
          flow={flow}
          focuses={byKeyboard}
          onHot={onHot}
          onUse={onUse}
        />
      </AnimatePresence>
    </motion.div>
  )
}

/** One level's slices. It comes from the orb, or back in from outside, and leaves the other way. */
function Level({
  choices,
  hot,
  size,
  flow,
  focuses,
  onHot,
  onUse,
}: {
  choices: Choice[]
  hot: number | null
  size: WheelSize
  flow: RefObject<Flow>
  focuses: boolean
  onHot: (slice: SliceAt | null) => void
  onUse: (slice: SliceAt) => void
}) {
  const reduced = useReducedMotion() === true
  const present = useIsPresent()
  const list = useRef<HTMLDivElement>(null)
  // Read when it leaves: the slice you chose runs into the orb, the others fold past it.
  const chosen = present ? null : flow.current.chosen

  useEffect(() => {
    // Gone back to before it had folded away, it is the same level again.
    if (focuses && present) list.current?.querySelector<HTMLElement>('button')?.focus()
  }, [focuses, present])

  // One `transform`, not `scale`: the browser then runs it apart from the page's own work.
  const at = (place: number) => `scale(${reduced ? 1 : place})`
  const spans = levelSpans(choices.length, hot)
  return (
    <motion.div
      ref={list}
      data-here={present || undefined}
      aria-hidden={!present}
      className="absolute top-0 left-0 size-0"
      variants={{
        before: () => ({ transform: at(flow.current.from), opacity: 0 }),
        here: { transform: at(1), opacity: 1 },
        after: () => ({ transform: at(flow.current.to), opacity: 0 }),
      }}
      initial="before"
      animate="here"
      exit="after"
      transition={
        reduced
          ? FADE
          : { transform: LEVEL, opacity: { duration: present ? 0.14 : 0.1, ease: 'easeOut' } }
      }
    >
      {choices.map((choice, index) => (
        <Slice
          key={choice.id}
          choice={choice}
          span={spans[index]}
          hot={hot === index || chosen === choice.id}
          into={chosen === choice.id && !reduced}
          size={size}
          onFocus={() => onHot(index)}
          onUse={() => present && onUse(index)}
        />
      ))}
    </motion.div>
  )
}

/** A section: its glow, and its icon and name over it. The stylesheet moves both when they change
 * place (`.orb-slice`). */
function Slice({
  choice,
  fixed,
  span: [from, to],
  hot,
  into = false,
  size,
  hidden = false,
  onFocus,
  onUse,
}: {
  choice: Choice
  /** Back and Close: they keep a little of their colour while nothing points at them. */
  fixed?: 'back' | 'close'
  span: Span
  hot: boolean
  /** Chosen: it runs into the orb. */
  into?: boolean
  size: WheelSize
  hidden?: boolean
  onFocus: () => void
  onUse: () => void
}) {
  const angle = (from + to) / 2
  const away = (size.inner + (size.outer - size.inner) * 0.54) * (into ? 0.1 : 1)
  const place = `translate(${(Math.cos(angle) * away).toFixed(1)}px, ${(Math.sin(angle) * away).toFixed(1)}px)`
  const glow = size.outer * GLOW_ACROSS
  const state = { 'data-hot': hot || undefined, 'data-lit': choice.lit || undefined }
  return (
    <>
      <span
        aria-hidden
        {...state}
        data-rest={hidden ? undefined : fixed}
        className="orb-glow"
        style={
          {
            width: glow,
            height: glow,
            margin: -glow / 2,
            transform: place,
            '--tone': choice.tone,
          } as CSSProperties
        }
      />
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-label={choice.count ? `${choice.label}, ${choice.count}` : choice.label}
        aria-haspopup={choice.items === undefined ? undefined : 'menu'}
        {...state}
        data-fixed={hidden ? undefined : fixed}
        onFocus={onFocus}
        onClick={(event) => event.detail === 0 && onUse()}
        style={
          {
            transform: `${place} translate(-50%, -50%)`,
            visibility: hidden ? 'hidden' : undefined,
            '--tone': choice.tone,
          } as CSSProperties
        }
        className="orb-slice absolute top-0 left-0 grid justify-items-center gap-1 whitespace-nowrap outline-none"
      >
        <span className="orb-slice-icon relative grid size-[46px] place-items-center md:size-16">
          <span className="size-[26px] md:size-9 [&>svg]:size-full">{choice.icon}</span>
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
      </button>
    </>
  )
}
