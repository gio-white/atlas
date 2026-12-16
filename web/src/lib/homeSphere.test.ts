import { describe, expect, it } from 'vitest'

import {
  bandsFrom,
  DEFAULT_SPHERE,
  dockProgress,
  normalise,
  parseSphereSettings,
  SILENCE,
  settle,
  sphereMotion,
  sphereTones,
} from './homeSphere'

describe('parseSphereSettings', () => {
  it('falls back to the defaults for missing or broken values', () => {
    expect(parseSphereSettings(null)).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('not json')).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('{"mode":"disco","source":"radio","on":"yes"}')).toEqual(
      DEFAULT_SPHERE,
    )
  })

  it('keeps what was chosen', () => {
    expect(
      parseSphereSettings('{"on":false,"mode":"voice","source":"input","deviceId":"abc"}'),
    ).toEqual({ on: false, mode: 'voice', source: 'input', deviceId: 'abc' })
  })
})

describe('bandsFrom', () => {
  it('is silent for an empty spectrum', () => {
    expect(bandsFrom(new Uint8Array(512), 46.875)).toEqual(SILENCE)
  })

  it('puts a low hum in the bass only', () => {
    const bins = new Uint8Array(512)
    for (let i = 1; i < 5; i++) bins[i] = 255 // up to ~234 Hz at 46.875 Hz a bin
    const bands = bandsFrom(bins, 46.875)
    expect(bands.bass).toBeGreaterThan(0.9)
    expect(bands.mid).toBe(0)
    expect(bands.high).toBe(0)
    expect(bands.level).toBeCloseTo(bands.bass * 0.5)
  })
})

describe('normalise', () => {
  it('lets a quiet source move the sphere as much as a loud one', () => {
    const peaks = { ...SILENCE }
    const quiet = { level: 0.1, bass: 0.1, mid: 0.1, high: 0.1 }
    expect(normalise(quiet, peaks, 16).bass).toBe(1)
  })

  it('remembers a loud moment for a while, so what follows looks quieter', () => {
    const peaks = { ...SILENCE }
    normalise({ level: 1, bass: 1, mid: 1, high: 1 }, peaks, 16)
    const after = normalise({ level: 0.4, bass: 0.4, mid: 0.4, high: 0.4 }, peaks, 1000)
    expect(after.bass).toBeGreaterThan(0.4)
    expect(after.bass).toBeLessThan(0.6)
  })
})

describe('normalise with means', () => {
  it('hums for a steady sound and pops on a change', () => {
    const peaks = { ...SILENCE }
    const means = { ...SILENCE }
    const steady = { level: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }
    let out = SILENCE
    for (let i = 0; i < 1000; i++) out = normalise(steady, peaks, 16, means)
    expect(out.bass).toBeCloseTo(0.4, 1)
    const beat = normalise({ level: 0.9, bass: 0.9, mid: 0.9, high: 0.9 }, peaks, 16, means)
    expect(beat.bass).toBeGreaterThan(0.9)
  })
})

describe('settle', () => {
  it('rises faster than it falls', () => {
    const up = settle(0, 1, 50)
    const down = 1 - settle(1, 0, 50)
    expect(up).toBeGreaterThan(down)
  })
})

describe('sphereTones and sphereMotion', () => {
  it('uses the accent for music, whatever voice is doing', () => {
    expect(sphereTones('music', 'thinking')).toEqual(['--accent', '--accent-strong'])
    expect(sphereMotion('music', 'thinking')).toEqual({ calm: 0, swirl: 0 })
  })

  it('waits calmly in cyan, swirls violet while thinking, and shows how it went', () => {
    expect(sphereTones('voice', 'idle')[0]).toBe('--voice')
    expect(sphereMotion('voice', 'idle').calm).toBe(1)
    expect(sphereTones('voice', 'thinking')[0]).toBe('--sphere-think')
    expect(sphereMotion('voice', 'thinking').swirl).toBe(1)
    expect(sphereTones('voice', 'good')[0]).toBe('--good')
    expect(sphereTones('voice', 'warn')[0]).toBe('--warn')
    expect(sphereTones('voice', 'bad')[0]).toBe('--bad')
  })
})

describe('dockProgress', () => {
  it('goes from the hero (0) to docked (1), gently at both ends', () => {
    expect(dockProgress(0)).toBe(0)
    expect(dockProgress(210)).toBeCloseTo(0.5)
    expect(dockProgress(42)).toBeLessThan(0.1)
    expect(dockProgress(5000)).toBe(1)
  })

  it('jumps halfway with less motion', () => {
    expect(dockProgress(200, true)).toBe(0)
    expect(dockProgress(220, true)).toBe(1)
  })
})
