import { describe, expect, it } from 'vitest'

import { pointCount, spherePoints } from './PointSphere'

describe('spherePoints', () => {
  it('puts every point on (or just off) the unit sphere', () => {
    const { positions, seeds } = spherePoints(500)
    expect(seeds).toHaveLength(500)
    for (let i = 0; i < 500; i++) {
      const r = Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
      expect(r).toBeGreaterThan(0.96)
      expect(r).toBeLessThan(1.04)
    }
  })

  it('draws fewer points on small screens', () => {
    expect(pointCount(300)).toBeLessThan(pointCount(800))
  })
})
