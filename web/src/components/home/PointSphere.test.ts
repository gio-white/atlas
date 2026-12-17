import { describe, expect, it } from 'vitest'

import { SPHERE_COLS, SPHERE_ROWS, sectionBand } from '@/lib/homeSphere'
import { SPECTRUM_BANDS } from '@/lib/spectrum'

import { pointCount, spherePoints } from './PointSphere'

describe('spherePoints', () => {
  it('puts every point on the unit sphere with a band and a dome weight', () => {
    const { positions, band, dome } = spherePoints(2000)
    for (let i = 0; i < 2000; i++) {
      expect(Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])).toBeCloseTo(
        1,
      )
      expect(Number.isInteger(band[i])).toBe(true)
      expect(band[i]).toBeGreaterThanOrEqual(0)
      expect(band[i]).toBeLessThan(SPECTRUM_BANDS)
      expect(dome[i]).toBeGreaterThanOrEqual(0)
      expect(dome[i]).toBeLessThanOrEqual(1)
    }
  })

  it('gives every section some points, peaking in its middle', () => {
    const { band, dome } = spherePoints(7200)
    const best = new Map<number, number>()
    for (let i = 0; i < band.length; i++)
      best.set(band[i], Math.max(best.get(band[i]) ?? 0, dome[i]))
    expect(best.size).toBe(SPECTRUM_BANDS)
    for (const peak of best.values()) expect(peak).toBeGreaterThan(0.7)
  })

  it('draws fewer points on small screens', () => {
    expect(pointCount(300)).toBeLessThan(pointCount(800))
  })
})

describe('sectionBand', () => {
  it('gives each of the 144 sections its own band', () => {
    const bands = new Set<number>()
    for (let row = 0; row < SPHERE_ROWS; row++)
      for (let col = 0; col < SPHERE_COLS; col++) bands.add(sectionBand(row, col))
    expect(bands.size).toBe(SPECTRUM_BANDS)
  })

  it('puts far-apart pitches side by side', () => {
    const near = (a: number, b: number) => Math.min(Math.abs(a - b), 144 - Math.abs(a - b))
    expect(near(sectionBand(3, 4), sectionBand(3, 5))).toBeGreaterThan(10)
    expect(near(sectionBand(3, 4), sectionBand(4, 4))).toBeGreaterThan(10)
  })
})
