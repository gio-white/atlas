import { describe, expect, it } from 'vitest'

import { ORB_SIZE } from './orbPlace'
import {
  nearestTile,
  railEdge,
  railGlass,
  railHub,
  railLayout,
  railOutline,
  railPlace,
  railPoint,
  swell,
  swellAt,
} from './orbRail'

const VIEW = { width: 1440, height: 900 }
const corner = { x: 1440 - 20 - ORB_SIZE, y: 900 - 20 - ORB_SIZE }

/** Where each tile's middle is on the screen. */
const middles = (layout: ReturnType<typeof railLayout>) => {
  const hub = railHub(layout, layout.radius)
  return layout.places.map((place) => {
    const { x, y } = railPoint(layout.radius, layout.middle + place / layout.radius)
    return { x: hub.x + x, y: hub.y + y }
  })
}

describe('railLayout', () => {
  it('keeps every tile on the screen, wherever the orb is', () => {
    for (const view of [VIEW, { width: 390, height: 844 }, { width: 820, height: 1100 }])
      for (const across of [0, 0.5, 1])
        for (const down of [0, 0.5, 1]) {
          const orb = {
            x: 12 + across * (view.width - 24 - ORB_SIZE),
            y: 76 + down * (view.height - 172 - ORB_SIZE),
          }
          for (const { x, y } of middles(railLayout(orb, 8, view, view.width < 700))) {
            expect(x).toBeGreaterThan(30)
            expect(x).toBeLessThan(view.width - 30)
            expect(y).toBeGreaterThan(30)
            expect(y).toBeLessThan(view.height - 30)
          }
        }
  })

  it('is a long flat arc that leaves by the left side, not the bottom', () => {
    const phone = { width: 390, height: 844 }
    const low = { x: 390 - 12 - ORB_SIZE, y: 844 - 96 - ORB_SIZE }
    for (const [orb, view, touch] of [
      [corner, VIEW, false],
      [low, phone, true],
    ] as const) {
      const layout = railLayout(orb, 7, view, touch)
      const at = middles(layout)
      // From low on the left up to the right.
      expect(at[0].x).toBeLessThan(at[6].x)
      expect(at[0].y).toBeGreaterThan(at[6].y)
      // Further across than down, all the way to where it has faded.
      const hub = railHub(layout, layout.radius)
      const reach = layout.end + layout.tile / 2 + layout.tail
      const tip = railPoint(layout.radius, layout.middle - reach / layout.radius)
      expect(at[0].x - (hub.x + tip.x)).toBeGreaterThan(hub.y + tip.y - at[0].y)
      if (touch) expect(hub.x + tip.x).toBeLessThan(0)
    }
  })

  it('passes clear of the orb, over it or, near the top, under it', () => {
    for (const y of [corner.y, 80]) {
      const layout = railLayout({ x: corner.x, y }, 7, VIEW, false)
      for (const point of middles(layout)) {
        const away = Math.hypot(point.x - layout.centre.x, point.y - layout.centre.y)
        expect(away).toBeGreaterThan(150)
        expect(point.y > layout.centre.y).toBe(y === 80)
      }
    }
  })

  it('reads from left to right on either side', () => {
    for (const y of [corner.y, 80]) {
      const [first, second] = middles(railLayout({ x: corner.x, y }, 7, VIEW, false))
      expect(first.x).toBeLessThan(second.x)
    }
  })
})

describe('the pointer on the rail', () => {
  const layout = railLayout(corner, 7, VIEW, false)

  it('finds the tile it is over or near, and nothing far off', () => {
    middles(layout).forEach((point, index) => {
      const place = railPlace(point, layout)
      expect(place).not.toBeNull()
      expect(nearestTile(place ?? 0, layout)).toBe(index)
    })
    const [first] = middles(layout)
    expect(railPlace({ x: first.x - 40, y: first.y }, layout)).not.toBeNull()
    expect(railPlace({ x: 300, y: 300 }, layout)).toBeNull()
    expect(railPlace(layout.centre, layout)).toBeNull()
  })

  it('grows the tile under it most, holds it still, and pushes the others aside evenly', () => {
    const { pitch } = layout
    expect(swell(0, pitch).scale).toBeCloseTo(1.36)
    expect(swell(0, pitch).shift).toBeCloseTo(0)
    expect(swell(pitch, pitch).scale).toBeGreaterThan(1)
    expect(swell(pitch, pitch).scale).toBeLessThan(1.36)
    expect(swell(pitch * 4, pitch).scale).toBe(1)
    expect(swell(pitch, pitch).shift).toBeCloseTo(-swell(-pitch, pitch).shift)
    // No jump where the pointer stops being felt.
    expect(swell(pitch * 1.9 - 0.01, pitch).shift).toBeCloseTo(swell(pitch * 1.9, pitch).shift, 2)
  })

  it('swells on the tile you are on, and moves on toward the next as the pointer does', () => {
    const [first, second] = layout.places
    expect(swellAt(first, first)).toBe(first)
    expect(swellAt(first + 20, first)).toBeLessThan(first + 20)
    expect(swellAt(second - 20, second)).toBeGreaterThan(swellAt(first + 20, first))
  })

  it('holds a grown tile inside its glass, with more room round it than at rest', () => {
    const { radius, tile } = layout
    const room = (scale: number) => railEdge(layout, radius, scale) - radius - (tile * scale) / 2
    expect(room(1)).toBeCloseTo(7)
    expect(room(1.36)).toBeGreaterThan(room(1))
  })

  it('draws a closed outline and a mask, even when folded to nothing', () => {
    const bend = { radius: layout.radius, turn: layout.middle, hub: { x: 270, y: 270 } }
    for (const open of [0, 1]) {
      const outline = railOutline(layout, bend, (place) => ({
        along: place * open,
        scale: 1,
      }))
      expect(outline).toMatch(/^M[-\d. ]+Q.*Z$/)
      const mask = railGlass(layout, { ...bend, open }, { along: 0, scale: 1.36 })
      expect(outline + mask).not.toContain('NaN')
    }
  })
})
