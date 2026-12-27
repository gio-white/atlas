/**
 * The orb's curved rail: where it opens by the orb, how its tiles sit on it, and how they grow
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
/** How far past its last tiles the rail runs on, fading into the page: at least this, and this
 * part of a wide screen. */
const RAIL_TAIL = 130
const TAIL_SHARE = 0.28
/** How far from the tile's middle the swell is drawn toward the tile: 0 stays with the pointer,
 * 1 sits on the tile. */
const HOLD = 0.6
/** How wide the bend is: this many screens across, within these. Tighter only when the tiles do
 * not fit, down to the tightest. */
const BEND = { screens: 1.1, least: 540, most: 2000, tightest: 190 }
/** How far the rail passes from the orb, and how far it leans toward the inside of the screen. */
const CLEAR = { touch: 132, mouse: 156 }
const LEAN = { touch: 0.2, mouse: 0.1 }
/** The closest two tiles may stand, before the bend tightens. */
const CLOSEST = 51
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
  /** How wide the rail bends. */
  radius: number
  tile: number
  /** From one tile's middle to the next. */
  pitch: number
  /** Where the grown orb stands. */
  centre: Point
  /** The direction the rail passes the orb in, and how far from it. */
  toward: number
  clear: number
  /** The direction of its tiles' middle, from the middle of the bend. */
  middle: number
  /** Each tile's place along the rail, from left to right. */
  places: number[]
  /** The place of the last tile at either end. */
  end: number
  /** How far the rail runs on past its last tiles. */
  tail: number
  /** The part of the screen it is drawn in. */
  box: { x: number; y: number; width: number; height: number }
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high))

const turnBetween = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))

export const railPoint = (radius: number, angle: number): Point => ({
  x: radius * Math.cos(angle),
  y: radius * Math.sin(angle),
})

/** The middle of the bend, on the screen. It lies far behind the orb, so the rail passes over it
 * as a long, flat arc. */
export function railHub(
  { centre, toward, clear }: Pick<RailLayout, 'centre' | 'toward' | 'clear'>,
  radius: number,
): Point {
  const { x, y } = railPoint(clear - radius, toward)
  return { x: centre.x + x, y: centre.y + y }
}

/**
 * The rail for `count` tiles by an orb whose top left corner is at `orb`: a wide arc over the orb,
 * or under it near the top, that runs out toward the sides of the screen. It bends as little as it
 * can with every tile on the screen, and its tiles stay as close to the orb as they fit.
 */
export function railLayout(orb: Point, count: number, view: View, touch: boolean): RailLayout {
  // Tiles on a touch screen are larger and carry their names.
  const tile = touch ? 52 : 46
  const widest = touch ? 57 : 56
  const clear = touch ? CLEAR.touch : CLEAR.mouse
  const centre = {
    x: clamp(orb.x + ORB_SIZE / 2, ORB_INSET, view.width - ORB_INSET),
    y: clamp(orb.y + ORB_SIZE / 2, ORB_INSET, view.height - ORB_INSET),
  }
  const below = centre.y < view.height * 0.4
  const lean = clamp((centre.x / view.width) * 2 - 1, -1, 1) * (touch ? LEAN.touch : LEAN.mouse)
  const toward = below ? Math.PI / 2 + lean : -Math.PI / 2 - lean
  const inset = TILE_INSET + (tile * (1 + GROWTH)) / 2
  // The end tiles move out as the others grow: keep that free too, as far as the width allows.
  const spare = (view.width - (count - 1) * widest) / 2 - inset
  const aside = inset + clamp(spare - 8, 0, (GROWTH * REACH * widest) / 2)
  // Clockwise is left to right over the orb, and right to left under it.
  const placesAt = (pitch: number) =>
    Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch * (below ? -1 : 1))
  const outside = (radius: number, places: number[], middle: number) => {
    const hub = railHub({ centre, toward, clear }, radius)
    return places.reduce((sum, place) => {
      const point = railPoint(radius, middle + place / radius)
      const x = hub.x + point.x
      const y = hub.y + point.y
      const over = [aside - x, x - (view.width - aside), inset - y, y - (view.height - inset)]
      // Squared, so two tiles a little out beat one a lot.
      return sum + over.reduce((total, by) => total + Math.max(0, by) ** 2, 0)
    }, 0)
  }
  const wide = clamp(view.width * BEND.screens, BEND.least, BEND.most)
  let best = { radius: wide, middle: toward, pitch: widest }
  let least = Number.POSITIVE_INFINITY
  for (let radius = wide; radius >= BEND.tightest && least >= 0.5; radius *= 0.93) {
    for (let pitch = widest; pitch >= CLOSEST && least >= 0.5; pitch -= 2) {
      const places = placesAt(pitch)
      for (let along = 0; along <= 480 && least >= 0.5; along += 8) {
        for (const side of along === 0 ? [0] : [-1, 1]) {
          const middle = toward + (side * along) / radius
          const over = outside(radius, places, middle)
          if (over < least - 0.5) {
            least = over
            best = { radius, middle, pitch }
          }
        }
      }
    }
  }
  const places = placesAt(best.pitch)
  const shape = {
    ...best,
    tile,
    centre,
    toward,
    clear,
    places,
    end: Math.abs(places[0] ?? 0),
    tail: Math.max(RAIL_TAIL, view.width * TAIL_SHARE),
  }
  return { ...shape, box: railBox(shape, view) }
}

/** The part of the screen the rail needs, its swell and soft edge included. */
function railBox(layout: Omit<RailLayout, 'box'>, view: View): RailLayout['box'] {
  const { radius, middle, tile } = layout
  const hub = railHub(layout, radius)
  const reach = railReach(layout)
  const room = tile * 2
  const line = Array.from({ length: 25 }, (_, i) =>
    railPoint(radius, middle + ((i / 12 - 1) * reach) / radius),
  )
  const xs = line.map((point) => hub.x + point.x)
  const ys = line.map((point) => hub.y + point.y)
  const x = Math.max(-room, Math.min(...xs) - room)
  const y = Math.max(-room, Math.min(...ys) - room)
  return {
    x,
    y,
    width: Math.min(view.width + room, Math.max(...xs) + room) - x,
    height: Math.min(view.height + room, Math.max(...ys) + room) - y,
  }
}

/** Where the pointer is on the rail: its place along it, or null when it is not on it. */
export function railPlace(point: Point, layout: RailLayout): number | null {
  const hub = railHub(layout, layout.radius)
  const dx = point.x - hub.x
  const dy = point.y - hub.y
  const away = Math.hypot(dx, dy) - layout.radius
  if (away < -HOLD_IN || away > HOLD_OUT) return null
  const place = turnBetween(layout.middle, Math.atan2(dy, dx)) * layout.radius
  return Math.abs(place) > layout.end + layout.tile ? null : place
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
export const railReach = ({ end, tile, tail }: Pick<RailLayout, 'end' | 'tile' | 'tail'>) =>
  end + tile / 2 + tail

/** From the rail's line to its edge, on either side of a tile grown to `scale`. */
const halfWidth = (tile: number, scale: number) =>
  (tile * scale) / 2 + RAIL_PAD + (SWELL_PAD * (scale - 1)) / GROWTH

const OUTLINE_STEPS = 64

/** The rail's bend as it is drawn now, `hub` from the corner of its box. */
type Bend = { radius: number; turn: number; hub: Point }

/**
 * The outline of the rail, round `hub`. The glass is as wide as the tiles on it need at each
 * point, so it swells and settles with them: `drawn` says where a place along it is now and how
 * grown a tile would be there.
 */
export function railOutline(
  layout: RailLayout,
  { radius, turn, hub }: Bend,
  drawn: (place: number) => { along: number; scale: number },
): string {
  const { tile } = layout
  const outer: Point[] = []
  const inner: Point[] = []
  for (let step = 0; step <= OUTLINE_STEPS; step++) {
    const { along, scale } = drawn(((2 * step) / OUTLINE_STEPS - 1) * railReach(layout))
    const angle = turn + along / radius
    const line = radius + rise(tile, scale)
    const half = halfWidth(tile, scale)
    outer.push(railPoint(line + half, angle))
    inner.unshift(railPoint(line - half, angle))
  }
  const write = ({ x, y }: Point) => `${(hub.x + x).toFixed(1)} ${(hub.y + y).toFixed(1)}`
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
  { radius, turn, hub, open }: Bend & { open: number },
): string {
  const degrees = (length: number) => ((length * open) / radius) * (180 / Math.PI)
  const whole = degrees(railReach(layout))
  const solid = degrees(railReach(layout) - layout.tail + 12)
  const from = (turn * 180) / Math.PI + 90 - whole
  const stop = (degree: number) => `${degree.toFixed(2)}deg`
  const ends = `transparent 0deg, #0006 ${stop((whole - solid) / 2)}, #000 ${stop(whole - solid)}`
  const back = `#000 ${stop(whole + solid)}, #0006 ${stop((3 * whole + solid) / 2)}, transparent ${stop(2 * whole)}`
  return `conic-gradient(from ${stop(from)} at ${hub.x.toFixed(1)}px ${hub.y.toFixed(1)}px, ${ends}, ${back})`
}

/**
 * The same shape as a mask for the blurred glass: a soft ring, and a soft round where it swells,
 * inside the fade of `railFade`. A clip path would do for the shape alone, but browsers then leave
 * the blur out of the fade. Use with `mask-composite: intersect, add, add`.
 */
export function railGlass(
  layout: RailLayout,
  bend: Bend & { open: number },
  { along, scale }: { along: number; scale: number },
): string {
  const { radius, turn, hub, open } = bend
  const half = halfWidth(layout.tile, 1)
  const px = (length: number) => `${length.toFixed(1)}px`
  const { x, y } = railPoint(radius + rise(layout.tile, scale), turn + (along * open) / radius)
  const round = halfWidth(layout.tile, scale)
  return [
    railFade(layout, bend),
    `radial-gradient(circle at ${px(hub.x + x)} ${px(hub.y + y)}, #000 ${px(round - 8)}, transparent ${px(round + 2)})`,
    `radial-gradient(circle at ${px(hub.x)} ${px(hub.y)}, transparent ${px(radius - half - 2)}, #000 ${px(radius - half + 8)}, #000 ${px(radius + half - 8)}, transparent ${px(radius + half + 2)})`,
  ].join(', ')
}

/** How far from the middle of the bend the rail's edge is, for a tile grown to `scale`. */
export const railEdge = (layout: RailLayout, radius: number, scale: number) =>
  radius + rise(layout.tile, scale) + halfWidth(layout.tile, scale)
