import { describe, expect, it } from 'vitest'

import {
  BandSprings,
  DEFAULT_SPHERE,
  dockProgress,
  parseSphereSettings,
  REACH,
  SpectrumFollower,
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

describe('SpectrumFollower', () => {
  it('lets a quiet source move the sphere', () => {
    const follower = new SpectrumFollower(2)
    const out = follower.follow(new Float32Array([0.1, 0.1]), 16)
    expect(out[0]).toBeGreaterThan(0.5)
  })

  it('hums for a steady sound and rises on a change', () => {
    const follower = new SpectrumFollower(1)
    let out = follower.out
    for (let i = 0; i < 1000; i++) out = follower.follow(new Float32Array([0.5]), 16)
    expect(out[0]).toBeCloseTo(0.3, 1)
    expect(follower.follow(new Float32Array([0.9]), 16)[0]).toBeGreaterThan(0.9)
  })

  it('contracts a little when a band falls quieter than usual', () => {
    const follower = new SpectrumFollower(1)
    for (let i = 0; i < 1000; i++) follower.follow(new Float32Array([0.6]), 16)
    expect(follower.follow(new Float32Array([0]), 16)[0]).toBeCloseTo(-0.3)
  })
})

describe('BandSprings', () => {
  it('eases toward its target, overshoots a little, and settles', () => {
    const springs = new BandSprings(1)
    const at = (ms: number) => {
      springs.step([1], ms)
      return springs.offsets[0]
    }
    const early = at(50)
    expect(early).toBeGreaterThan(0)
    expect(early).toBeLessThan(REACH * 0.5) // no jump
    let peak = 0
    for (let i = 0; i < 120; i++) peak = Math.max(peak, at(16))
    expect(peak).toBeGreaterThan(REACH)
    expect(peak).toBeLessThan(REACH * 1.2) // a small overshoot only
    expect(springs.offsets[0]).toBeCloseTo(REACH, 3)
  })

  it('stays stable through a very slow frame', () => {
    const springs = new BandSprings(1)
    springs.step([1], 5000)
    expect(Math.abs(springs.offsets[0])).toBeLessThan(REACH * 1.5)
  })

  it('moves half as far with less strength', () => {
    const springs = new BandSprings(1)
    for (let i = 0; i < 300; i++) springs.step([1], 16, 0.5)
    expect(springs.offsets[0]).toBeCloseTo(REACH / 2, 3)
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
