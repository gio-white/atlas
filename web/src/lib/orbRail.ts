/**
 * The orb's curved rail: where it opens round the orb, how its tiles sit on it, and how they grow
 * under the pointer. Angles are in radians, clockwise from the right, as on the screen.
 *
 * A tile's place is a length along the rail, 0 in the middle, so the rail is reasoned about as the
 * straight one it would be and bent only when it is drawn.
 */

import { ORB_SIZE, type Point } from '@/lib/orbPlace'

type View = { width: number; height: number }

/** The rail's padding and corners: the tiles' 16px plus 6px is its 22px. */
const RAIL_PAD = 6
const RAIL_CORNER = 22
/** How much bigger the tile under the pointer gets. */
const GROWTH = 0.36
/** How far along the rail the pointer is felt, in tiles. */
const REACH = 2.2
/** How far in from the edges the grown orb stands, and how far the tiles keep from them. */
const ORB_INSET = 94
const TILE_INSET = 10
/** Its hold on the pointer: this far inside and outside the line the tiles sit on. */
const HOLD_IN = 62
const HOLD_OUT = 76

export type RailSize = { radius: number; tile: number; pitch: number }

/** Tiles on a touch screen are larger and carry their names. */
export const railSize = (touch: boolean): RailSize =>
  touch ? { radius: 184, tile: 52, pitch: 57 } : { radius: 196, tile: 46, pitch: 52 }

export type RailLayout = RailSize & {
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
 * inside of the screen, and turns only as far as it takes for every tile to fit.
 */
export function railLayout(orb: Point, count: number, view: View, touch: boolean): RailLayout {
  const size = railSize(touch)
  const { radius, tile, pitch } = size
  const at = { x: orb.x + ORB_SIZE / 2, y: orb.y + ORB_SIZE / 2 }
  const centre = {
    x: clamp(at.x, ORB_INSET, view.width - ORB_INSET),
    y: clamp(at.y, ORB_INSET, view.height - ORB_INSET),
  }
  const places = Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch)
  const inset = TILE_INSET + (tile * (1 + GROWTH)) / 2
  const outside = (middle: number) =>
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
  let middle = inward
  let least = Number.POSITIVE_INFINITY
  for (let step = 0; step <= 60; step++) {
    for (const side of step === 0 ? [0] : [-1, 1]) {
      const turned = inward + (side * step * Math.PI) / 60
      const over = outside(turned)
      if (over < least - 0.5) {
        least = over
        middle = turned
      }
    }
  }
  return { ...size, centre, middle, places }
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

/** The outline of the bent rail from `start` to `end` (lengths along it, tiles and padding
 * included), its corners rounded, round `(at, at)`. */
export function railOutline(layout: RailLayout, turn: number, ends: [number, number], at: number) {
  const { radius, tile } = layout
  const half = tile / 2 + RAIL_PAD
  const outer = radius + half
  const inner = radius - half
  const r = RAIL_CORNER
  const outerTurn = Math.asin(r / (outer - r))
  const innerTurn = Math.asin(r / (inner + r))
  // Never shorter than its own corners.
  const middle = (ends[0] + ends[1]) / 2 / radius
  const span = Math.max((ends[1] - ends[0]) / 2 / radius, innerTurn + 0.01)
  const from = turn + middle - span
  const to = turn + middle + span
  const p = (distance: number, angle: number) => {
    const { x, y } = railPoint(distance, angle)
    return `${(at + x).toFixed(1)} ${(at + y).toFixed(1)}`
  }
  const outerEnd = (outer - r) * Math.cos(outerTurn)
  const innerEnd = (inner + r) * Math.cos(innerTurn)
  const large = (angle: number) => (angle > Math.PI ? 1 : 0)
  return [
    `M${p(outer, from + outerTurn)}`,
    `A${outer} ${outer} 0 ${large(2 * (span - outerTurn))} 1 ${p(outer, to - outerTurn)}`,
    `A${r} ${r} 0 0 1 ${p(outerEnd, to)}`,
    `L${p(innerEnd, to)}`,
    `A${r} ${r} 0 0 1 ${p(inner, to - innerTurn)}`,
    `A${inner} ${inner} 0 ${large(2 * (span - innerTurn))} 0 ${p(inner, from + innerTurn)}`,
    `A${r} ${r} 0 0 1 ${p(innerEnd, from)}`,
    `L${p(outerEnd, from)}`,
    `A${r} ${r} 0 0 1 ${p(outer, from + outerTurn)}Z`,
  ].join('')
}

/** How far past the last tile's middle the rail reaches, for a tile grown to `scale`. */
export const railEnd = (tile: number, scale: number) => (tile * scale) / 2 + RAIL_PAD
