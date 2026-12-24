/**
 * The orb's curved rail: where it opens round the orb, how its tiles sit on it, and how they grow
 * under the pointer. Angles are in radians, clockwise from the right, as on the screen.
 *
 * A tile's place is a length along the rail, 0 in the middle, so the rail is reasoned about as the
 * straight one it would be and bent only when it is drawn.
 */

import { ORB_SIZE, type Point } from '@/lib/orbPlace'

type View = { width: number; height: number }

/** Glass between a tile and the rail's edge, and how much more there is round a grown one, so the
 * rail itself is seen to swell. */
const RAIL_PAD = 7
const SWELL_PAD = 9
/** How far past its last tiles the rail runs on, fading into the page. */
const RAIL_TAIL = 104
/** How far from the tile's middle the swell is drawn toward the tile: 0 stays with the pointer,
 * 1 sits on the tile. */
const HOLD = 0.6
/** The bend is as wide as the screen allows, never tighter than the first. */
const TIGHTEST = 184
const WIDEST = { touch: 236, mouse: 284 }
/** How much bigger the tile under the pointer gets. */
const GROWTH = 0.36
/** How far along the rail the pointer is felt, in tiles. */
const REACH = 1.9
/** How far in from the edges the grown orb stands, and how far the tiles keep from them. */
const ORB_INSET = 94
const TILE_INSET = 10
/** Its hold on the pointer: this far inside and outside the line the tiles sit on. */
const HOLD_IN = 62
const HOLD_OUT = 76

export type RailLayout = {
  /** From the orb's middle to the line the tiles sit on. */
  radius: number
  tile: number
  /** From one tile's middle to the next. */
  pitch: number
  /** Where the grown orb stands, the centre the rail bends round. */
  centre: Point
  /** The direction of the rail's middle. */
  middle: number
  /** Each tile's place along the rail. */
  places: number[]
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high))

const turnBetween = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))

export const railPoint = (radius: number, angle: number): Point => ({
  x: radius * Math.cos(angle),
  y: radius * Math.sin(angle),
})

/**
 * The rail for `count` tiles round an orb whose top left corner is at `orb`. It opens toward the
 * inside of the screen, on the widest bend that fits, and turns only as far as it takes for every
 * tile to fit.
 */
export function railLayout(orb: Point, count: number, view: View, touch: boolean): RailLayout {
  // Tiles on a touch screen are larger and carry their names.
  const tile = touch ? 52 : 46
  const pitch = touch ? 57 : 56
  const at = { x: orb.x + ORB_SIZE / 2, y: orb.y + ORB_SIZE / 2 }
  const centre = {
    x: clamp(at.x, ORB_INSET, view.width - ORB_INSET),
    y: clamp(at.y, ORB_INSET, view.height - ORB_INSET),
  }
  const places = Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch)
  const inset = TILE_INSET + (tile * (1 + GROWTH)) / 2
  const outside = (radius: number, middle: number) =>
    places.reduce((sum, place) => {
      const point = railPoint(radius, middle + place / radius)
      const x = centre.x + point.x
      const y = centre.y + point.y
      const over = [inset - x, x - (view.width - inset), inset - y, y - (view.height - inset)]
      // Squared, so two tiles a little out beat one a lot.
      return sum + over.reduce((total, by) => total + Math.max(0, by) ** 2, 0)
    }, 0)
  // From -1 at the left or top to 1 at the right or bottom; in the middle it opens upward.
  const across = (at.x / view.width) * 2 - 1
  const down = (at.y / view.height) * 2 - 1
  const inward = Math.hypot(across, down) < 0.25 ? -Math.PI / 2 : Math.atan2(-down, -across)
  let best = { radius: TIGHTEST, middle: inward }
  let least = Number.POSITIVE_INFINITY
  for (let radius = touch ? WIDEST.touch : WIDEST.mouse; radius >= TIGHTEST; radius -= 10) {
    for (let step = 0; step <= 60; step++) {
      for (const side of step === 0 ? [0] : [-1, 1]) {
        const middle = inward + (side * step * Math.PI) / 60
        const over = outside(radius, middle)
        if (over < least - 0.5) {
          least = over
          best = { radius, middle }
        }
      }
    }
    if (least < 0.5) break
  }
  return { ...best, tile, pitch, centre, places }
}

/** Where the pointer is on the rail: its place along it, or null when it is not on it. */
export function railPlace(point: Point, layout: RailLayout): number | null {
  const dx = point.x - layout.centre.x
  const dy = point.y - layout.centre.y
  const away = Math.hypot(dx, dy) - layout.radius
  if (away < -HOLD_IN || away > HOLD_OUT) return null
  const place = turnBetween(layout.middle, Math.atan2(dy, dx)) * layout.radius
  const end = (layout.places.at(-1) ?? 0) + layout.tile
  return Math.abs(place) > end ? null : place
}

/** How much a tile `from` the pointer grows, and how far its neighbours' growth pushes it. Like
 * the Dock on a Mac: the tile under the pointer stays under it, and the rest make room. */
export function swell(from: number, pitch: number): { scale: number; shift: number } {
  const reach = REACH * pitch
  if (Math.abs(from) >= reach) return { scale: 1, shift: (Math.sign(from) * GROWTH * reach) / 2 }
  const turn = (Math.PI * from) / reach
  return {
    scale: 1 + (GROWTH * (1 + Math.cos(turn))) / 2,
    shift: GROWTH * (from / 2 + (reach / (2 * Math.PI)) * Math.sin(turn)),
  }
}

/** The tile nearest the pointer at `at` along the rail, as it is drawn there. */
export function nearestTile(at: number, layout: RailLayout): number {
  let nearest = 0
  let least = Number.POSITIVE_INFINITY
  layout.places.forEach((place, i) => {
    const away = Math.abs(place + swell(place - at, layout.pitch).shift - at)
    if (away < least) {
      least = away
      nearest = i
    }
  })
  return nearest
}

/** Where the rail swells for a pointer at `at` whose tile sits at `place`: mostly on the tile, so
 * the glass gathers round it and lets go as the next one takes over. */
export const swellAt = (at: number, place: number) => at + (place - at) * HOLD

/** How far a tile grown to `scale` stands out from the rail's line. */
export const rise = (tile: number, scale: number) => ((scale - 1) * tile) / 3

/** How far to each side of its middle the rail runs, its fading ends included. */
export const railReach = (layout: RailLayout) =>
  (layout.places.at(-1) ?? 0) + layout.tile / 2 + RAIL_TAIL

/** From the rail's line to its edge, on either side of a tile grown to `scale`. */
const halfWidth = (tile: number, scale: number) =>
  (tile * scale) / 2 + RAIL_PAD + (SWELL_PAD * (scale - 1)) / GROWTH

const OUTLINE_STEPS = 56

/**
 * The outline of the rail, round `(at, at)`. The glass is as wide as the tiles on it need at each
 * point, so it swells and settles with them: `drawn` says where a place along it is now and how
 * grown a tile would be there. `reach` is how far it runs to each side of `turn`.
 */
export function railOutline(
  { tile }: RailLayout,
  { radius, turn, reach, at }: { radius: number; turn: number; reach: number; at: number },
  drawn: (place: number) => { along: number; scale: number },
): string {
  const outer: Point[] = []
  const inner: Point[] = []
  for (let step = 0; step <= OUTLINE_STEPS; step++) {
    const { along, scale } = drawn(((2 * step) / OUTLINE_STEPS - 1) * reach)
    const angle = turn + along / radius
    const line = radius + rise(tile, scale)
    const half = halfWidth(tile, scale)
    outer.push(railPoint(line + half, angle))
    inner.unshift(railPoint(line - half, angle))
  }
  const write = ({ x, y }: Point) => `${(at + x).toFixed(1)} ${(at + y).toFixed(1)}`
  // Each point bends the line toward it, so the edge is smooth between them.
  const edge = (points: Point[]) =>
    points
      .slice(1, -1)
      .map((point, i) => {
        const next = points[i + 2]
        const end =
          i === points.length - 3 ? next : { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 }
        return `Q${write(point)} ${write(end)}`
      })
      .join('')
  return `M${write(outer[0])}${edge(outer)}L${write(inner[0])}${edge(inner)}Z`
}

/** The mask that fades both ends of the rail into the page. */
export function railFade(
  layout: RailLayout,
  { radius, turn, open }: { radius: number; turn: number; open: number },
): string {
  const degrees = (length: number) => ((length * open) / radius) * (180 / Math.PI)
  const whole = degrees(railReach(layout))
  const solid = degrees(railReach(layout) - RAIL_TAIL + 12)
  const from = (turn * 180) / Math.PI + 90 - whole
  const stop = (degree: number) => `${degree.toFixed(1)}deg`
  const ends = `transparent 0deg, #0006 ${stop((whole - solid) / 2)}, #000 ${stop(whole - solid)}`
  const back = `#000 ${stop(whole + solid)}, #0006 ${stop((3 * whole + solid) / 2)}, transparent ${stop(2 * whole)}`
  return `conic-gradient(from ${stop(from)}, ${ends}, ${back})`
}

/**
 * The same shape as a mask for the blurred glass: a soft ring, and a soft round where it swells,
 * inside the fade of `railFade`. A clip path would do for the shape alone, but browsers then leave
 * the blur out of the fade. Use with `mask-composite: intersect, add, add`.
 */
export function railGlass(
  layout: RailLayout,
  bend: { radius: number; turn: number; open: number },
  { along, scale }: { along: number; scale: number },
): string {
  const { radius, turn, open } = bend
  const half = halfWidth(layout.tile, 1)
  const px = (length: number) => `${length.toFixed(1)}px`
  const { x, y } = railPoint(radius + rise(layout.tile, scale), turn + (along * open) / radius)
  const round = halfWidth(layout.tile, scale)
  return [
    railFade(layout, bend),
    `radial-gradient(circle at ${px(RAIL_ROOM + x)} ${px(RAIL_ROOM + y)}, #000 ${px(round - 8)}, transparent ${px(round + 2)})`,
    `radial-gradient(circle at center, transparent ${px(radius - half - 2)}, #000 ${px(radius - half + 8)}, #000 ${px(radius + half - 8)}, transparent ${px(radius + half + 2)})`,
  ].join(', ')
}

/** Room for the widest rail, its grown tiles and its soft edge on each side of the orb's centre. */
export const RAIL_ROOM = WIDEST.mouse + 84

/** How far out from the orb the rail's edge is, for a tile grown to `scale`. */
export const railEdge = (layout: RailLayout, radius: number, scale: number) =>
  radius + rise(layout.tile, scale) + halfWidth(layout.tile, scale)
