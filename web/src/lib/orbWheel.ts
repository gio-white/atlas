/**
 * The orb's menu as sections round it (`components/orb/OrbWheel.tsx`): how large it is, where
 * each section lies, the outline of its glow, and which one a point is on. No section has an edge you
 * can see; these are the places that answer. Angles run clockwise from the right,
 * in radians. **Back** and **Close** share a fixed place at the bottom; the level's own slices
 * fill the rest, clockwise from the lower left.
 */

export type Point = { x: number; y: number }
type View = { width: number; height: number }

export type WheelSize = {
  /** The orb's radius in the bar, and in the middle of the circle. */
  rest: number
  big: number
  /** Where sections start, and where they stop answering. */
  inner: number
  outer: number
  /** How far up the orb is dragged before the menu opens. */
  lift: number
}

/** Narrower than this it is a phone's (Tailwind's `md`). */
const PHONE_WIDTH = 768
const PHONE: WheelSize = {
  rest: 31,
  big: 57,
  inner: 69,
  outer: 184,
  lift: 96,
}
const DESKTOP: WheelSize = {
  rest: 34,
  big: 90,
  inner: 109,
  outer: 276,
  lift: 120,
}
/** The least room between the circle and the edge of the screen. */
const MARGIN = 11

/** The circle for a screen, made smaller where it would not fit. */
export function wheelSize(view: View): WheelSize {
  const size = view.width < PHONE_WIDTH ? PHONE : DESKTOP
  const room = Math.min(view.width, view.height) / 2 - MARGIN
  const fit = Math.max(0.3, Math.min(1, room / size.outer))
  return {
    ...size,
    big: size.big * fit,
    inner: size.inner * fit,
    outer: size.outer * fit,
  }
}

/** Where the menu opens: on a phone at the bottom, near the thumb; otherwise a little below the middle,
 * toward the dock it came from. */
export function wheelCentre(view: View, size: WheelSize): Point {
  const reach = size.outer + MARGIN
  const lowest = view.height - reach
  const y = view.width < PHONE_WIDTH ? lowest - 21 : view.height * 0.575
  return { x: view.width / 2, y: Math.max(reach, Math.min(lowest, y)) }
}

/** Where a slice starts and ends. */
export type Span = readonly [number, number]

const DOWN = Math.PI / 2
/** Half of the bottom that Back and Close share. */
const HALF = 0.6
const START = DOWN + HALF
const AROUND = 2 * Math.PI - 2 * HALF

/** The slices of a level. The one under the pointer (`hot`) is wider and the others make room. */
export function levelSpans(count: number, hot: number | null = null): Span[] {
  const extra = hot === null ? 0 : count > 5 ? 0.3 : 0.12
  const unit = AROUND / (count + extra)
  let from = START
  return Array.from({ length: count }, (_, index) => {
    const start = from
    from += unit * (index === hot ? 1 + extra : 1)
    return [start, from] as const
  })
}

/** On the first level Close has the whole bottom; inside an area Back takes its left half. */
export function fixedSpans(inside: boolean): { close: Span; back: Span } {
  const middle = inside ? DOWN : START
  return { close: [DOWN - HALF, middle], back: [middle, START] }
}

export type SliceAt = number | 'back' | 'close'

/** The slice at a point measured from the circle's centre. It asks the slices' places at rest, so
 * nothing flickers while they grow. */
export function sliceAt(
  { x, y }: Point,
  size: WheelSize,
  count: number,
  inside: boolean,
): SliceAt | null {
  const away = Math.hypot(x, y)
  if (away < size.inner - 6 || away > size.outer + 14) return null
  const turn = 2 * Math.PI
  const past = (Math.atan2(y, x) - (DOWN - HALF) + 2 * turn) % turn
  if (past < 2 * HALF) return inside && past >= HALF ? 'back' : 'close'
  return Math.min(count - 1, Math.floor(((past - 2 * HALF) / AROUND) * count))
}

/** The outline of a slice's glow around 0,0, from `r0` to `r1`; it is drawn blurred. Empty while the
 * slice is too narrow to draw. */
export function sliceOutline(r0: number, r1: number, [from, to]: Span): string {
  if (to - from < 0.05) return ''
  const at = (radius: number, angle: number) =>
    `${(Math.cos(angle) * radius).toFixed(2)} ${(Math.sin(angle) * radius).toFixed(2)}`
  const large = to - from > Math.PI ? 1 : 0
  return `M${at(r0, from)}L${at(r1, from)}A${r1} ${r1} 0 ${large} 1 ${at(r1, to)}L${at(r0, to)}A${r0} ${r0} 0 ${large} 0 ${at(r0, from)}Z`
}
