import { describe, expect, it } from 'vitest'

import { glassDisplacement, roundedRectDistance } from './glassMap'

const pill = { width: 40, height: 100, radius: 999, bezel: 8 }

function pixel(data: Uint8ClampedArray, x: number, y: number) {
  const i = (y * pill.width + x) * 4
  return { r: data[i], g: data[i + 1] }
}

describe('roundedRectDistance', () => {
  it('is negative inside, zero on the edge, positive outside', () => {
    expect(roundedRectDistance(20, 50, pill)).toBeCloseTo(-20)
    expect(roundedRectDistance(0, 50, pill)).toBeCloseTo(0)
    expect(roundedRectDistance(-3, 50, pill)).toBeCloseTo(3)
  })
})

describe('glassDisplacement', () => {
  const data = glassDisplacement(pill)

  it('leaves the middle untouched', () => {
    expect(pixel(data, 20, 50)).toEqual({ r: 128, g: 128 })
  })

  it('looks inward at the rim', () => {
    // Left rim: look right (red above 128). Right rim: look left.
    expect(pixel(data, 0, 50).r).toBeGreaterThan(200)
    expect(pixel(data, 39, 50).r).toBeLessThan(56)
    // The vertical shift on a straight side is nil.
    expect(pixel(data, 0, 50).g).toBe(128)
  })

  it('bends less further in', () => {
    expect(pixel(data, 2, 50).r).toBeLessThan(pixel(data, 0, 50).r)
    expect(pixel(data, 2, 50).r).toBeGreaterThan(128)
  })
})
