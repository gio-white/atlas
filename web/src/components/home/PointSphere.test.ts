import { describe, expect, it } from 'vitest'

import { SPECTRUM_BANDS } from '@/lib/spectrum'

import { pointCount, spherePoints } from './PointSphere'

describe('spherePoints', () => {
  it('puts every point on the unit sphere, with its band and a soft weight', () => {
    const { positions, band, weight } = spherePoints(800)
    for (let i = 0; i < 800; i++) {
      const y = positions[i * 3 + 1]
      expect(Math.hypot(positions[i * 3], y, positions[i * 3 + 2])).toBeCloseTo(1)
      expect(band[i]).toBeCloseTo(Math.abs(y) * (SPECTRUM_BANDS - 1))
      expect(weight[i]).toBeGreaterThanOrEqual(0.5)
      expect(weight[i]).toBeLessThanOrEqual(1)
    }
  })

  it('ties the lows to the equator and the highs to the poles', () => {
    const { band } = spherePoints(801)
    expect(band[400]).toBeLessThan(0.1) // the middle point sits on the equator
    expect(band[0]).toBeGreaterThan(SPECTRUM_BANDS - 1.1)
  })

  it('draws fewer points on small screens', () => {
    expect(pointCount(300)).toBeLessThan(pointCount(800))
  })
})
