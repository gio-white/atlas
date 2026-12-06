import { describe, expect, it } from 'vitest'

import { fillNoise, loopable } from './focusAudio'

function seeded(seed = 7) {
  let value = seed
  return () => {
    value = (value * 16807) % 2147483647
    return value / 2147483647
  }
}

describe('fillNoise', () => {
  it.each(['white', 'pink', 'brown'] as const)('keeps %s noise within about ±1', (colour) => {
    const out = new Float32Array(48_000)
    fillNoise(out, colour, seeded())
    const peak = out.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
    expect(peak).toBeGreaterThan(0.05)
    expect(peak).toBeLessThan(1.5)
  })

  it('makes brown noise smoother than white noise', () => {
    const roughness = (colour: 'white' | 'brown') => {
      const out = new Float32Array(10_000)
      fillNoise(out, colour, seeded())
      let sum = 0
      for (let i = 1; i < out.length; i++) sum += Math.abs(out[i] - out[i - 1])
      return sum / out.length
    }
    expect(roughness('brown')).toBeLessThan(roughness('white') / 5)
  })
})

describe('loopable', () => {
  it('joins the end back to the start without a jump', () => {
    const raw = Float32Array.from({ length: 120 }, (_, i) => i / 10)
    const out = loopable(raw, 20)
    expect(out.length).toBe(100)
    // The wrap from the last sample to the first continues the ramp past the end.
    expect(out[0] - out[99]).toBeCloseTo(0.1)
    expect(out[50]).toBe(raw[50])
  })
})
