import { describe, expect, it } from 'vitest'

import { ringLayout, ringPoints } from './PointSphere'

describe('ringPoints', () => {
  it('lines the points up on rings of latitude, more on the wide rings', () => {
    const { positions, ringOf, seeds } = ringPoints(10, 60)
    expect(seeds).toHaveLength(ringOf.length)
    const perRing = new Map<number, number[]>()
    for (let i = 0; i < ringOf.length; i++) {
      const r = Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
      expect(r).toBeCloseTo(1)
      const ys = perRing.get(ringOf[i]) ?? []
      ys.push(positions[i * 3 + 1])
      perRing.set(ringOf[i], ys)
    }
    expect(perRing.size).toBe(10)
    for (const ys of perRing.values()) expect(new Set(ys.map((y) => y.toFixed(6))).size).toBe(1)
    const sizes = [...perRing.values()].map((ys) => ys.length)
    expect(Math.max(...sizes)).toBe(sizes[4])
    expect(sizes[0]).toBeLessThan(sizes[4])
  })

  it('draws fewer points on small screens', () => {
    const small = ringLayout(300)
    const large = ringLayout(800)
    expect(small.rings * small.widest).toBeLessThan(large.rings * large.widest)
  })
})
