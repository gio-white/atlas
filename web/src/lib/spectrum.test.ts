import { describe, expect, it } from 'vitest'

import { SPECTRUM_BANDS, spectrumBands } from './spectrum'

describe('spectrumBands', () => {
  it('is silent for an empty spectrum', () => {
    const out = new Float32Array(SPECTRUM_BANDS)
    spectrumBands(new Uint8Array(2048), 11.72, out)
    expect([...out].every((v) => v === 0)).toBe(true)
  })

  it('puts a low hum in the first bands and nothing in the top ones', () => {
    const bins = new Uint8Array(2048)
    for (let i = 5; i < 10; i++) bins[i] = 255 // ~60–117 Hz at 11.72 Hz a bin
    const out = new Float32Array(SPECTRUM_BANDS)
    spectrumBands(bins, 11.72, out)
    expect(out[0]).toBeGreaterThan(0.9)
    expect(out[SPECTRUM_BANDS - 1]).toBe(0)
  })

  it('gives every band at least one bin, even with coarse bins', () => {
    const bins = new Uint8Array(512).fill(128)
    const out = new Float32Array(SPECTRUM_BANDS)
    spectrumBands(bins, 46.9, out)
    expect([...out].every((v) => v > 0.4)).toBe(true)
  })
})
