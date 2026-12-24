import { describe, expect, it } from 'vitest'

import { ORB_SIZE } from './orbPlace'
import { nearestTile, railLayout, railOutline, railPlace, railPoint, swell } from './orbRail'

const VIEW = { width: 1440, height: 900 }
const corner = { x: 1440 - 20 - ORB_SIZE, y: 900 - 20 - ORB_SIZE }

/** Where each tile's middle is on the screen. */
const middles = (layout: ReturnType<typeof railLayout>) =>
  layout.places.map((place) => {
    const { x, y } = railPoint(layout.radius, layout.middle + place / layout.radius)
    return { x: layout.centre.x + x, y: layout.centre.y + y }
  })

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

  it('leans in from the corner and opens toward the page', () => {
    const layout = railLayout(corner, 7, VIEW, false)
    expect(layout.centre.x).toBeLessThan(corner.x + ORB_SIZE / 2)
    for (const { x } of middles(layout)) expect(x).toBeLessThan(layout.centre.x + 40)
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
    expect(swell(pitch * 2.2 - 0.01, pitch).shift).toBeCloseTo(swell(pitch * 2.2, pitch).shift, 2)
  })

  it('draws a closed outline even when folded to nothing', () => {
    expect(railOutline(layout, layout.middle, [0, 0], 270)).toMatch(/^M[-\d. ]+A.*Z$/)
    expect(railOutline(layout, layout.middle, [0, 0], 270)).not.toContain('NaN')
  })
})
