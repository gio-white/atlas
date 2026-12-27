import { describe, expect, it } from 'vitest'

import {
  fixedSpans,
  levelSpans,
  type SliceAt,
  sliceAt,
  sliceOutline,
  wheelCentre,
  wheelSize,
} from './orbWheel'

const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }
const LANDSCAPE = { width: 844, height: 390 }

describe('the circle', () => {
  it('fits every screen, with the orb inside it', () => {
    for (const view of [PHONE, DESKTOP, LANDSCAPE, { width: 320, height: 568 }]) {
      const size = wheelSize(view)
      const centre = wheelCentre(view, size)
      expect(centre.x - size.outer).toBeGreaterThanOrEqual(0)
      expect(centre.x + size.outer).toBeLessThanOrEqual(view.width)
      expect(centre.y - size.outer).toBeGreaterThanOrEqual(0)
      expect(centre.y + size.outer).toBeLessThanOrEqual(view.height)
      expect(size.big).toBeLessThan(size.inner)
    }
  })

  it('opens near the thumb on a phone, and just below the middle on a computer', () => {
    const phone = wheelSize(PHONE)
    expect(wheelCentre(PHONE, phone).y + phone.outer).toBeGreaterThan(PHONE.height - 40)
    const { y } = wheelCentre(DESKTOP, wheelSize(DESKTOP))
    expect(y).toBeGreaterThan(DESKTOP.height / 2)
    expect(y).toBeLessThan(DESKTOP.height * 0.65)
  })
})

describe('slices', () => {
  it('fill the circle without a gap or an overlap, also while one is wider', () => {
    for (const hot of [null, 0, 3]) {
      const { close, back } = fixedSpans(true)
      const all = [close, back, ...levelSpans(8, hot)]
      for (let i = 1; i < all.length; i++) expect(all[i][0]).toBeCloseTo(all[i - 1][1])
      expect(all[all.length - 1][1] - close[0]).toBeCloseTo(2 * Math.PI)
    }
    const [first, second] = levelSpans(8, 0)
    expect(first[1] - first[0]).toBeGreaterThan(second[1] - second[0])
  })

  it('give Close the whole bottom until there is somewhere to go back to', () => {
    const first = fixedSpans(false)
    const inside = fixedSpans(true)
    expect(first.back[1] - first.back[0]).toBe(0)
    expect(first.close[1]).toBe(inside.back[1])
    // Close is found in the same place on every level.
    expect(inside.close[0]).toBe(first.close[0])
  })

  it('answer over their whole face', () => {
    const size = wheelSize(PHONE)
    const point = (angle: number, radius: number) => ({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    })
    for (const count of [2, 4, 8])
      for (const inside of [false, true]) {
        const { close, back } = fixedSpans(inside)
        const slices: [SliceAt, readonly [number, number]][] = [
          ['close', close],
          ...(inside ? [['back', back] as [SliceAt, readonly [number, number]]] : []),
          ...levelSpans(count).map((span, i) => [i, span] as [SliceAt, readonly [number, number]]),
        ]
        for (const [id, [from, to]] of slices)
          for (const share of [0.02, 0.5, 0.98])
            for (const radius of [size.inner + 1, size.outer - 1])
              expect(sliceAt(point(from + (to - from) * share, radius), size, count, inside)).toBe(
                id,
              )
      }
    expect(sliceAt({ x: 0, y: 10 }, size, 8, false)).toBeNull()
    expect(sliceAt({ x: 0, y: size.outer + 40 }, size, 8, false)).toBeNull()
  })

  it('draw nothing while too narrow, and a closed outline otherwise', () => {
    const size = wheelSize(DESKTOP)
    expect(sliceOutline(size.inner, size.outer, [1, 1])).toBe('')
    expect(sliceOutline(size.inner, size.outer, [1, 2])).toMatch(/^M.*Z$/)
    // A slice alone on its level is over half a turn.
    expect(sliceOutline(size.inner, size.outer, [0, 4])).toContain(' 0 1 1 ')
  })
})
