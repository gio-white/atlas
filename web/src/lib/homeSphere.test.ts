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
  const steady = (follower: SpectrumFollower, value: number) => {
    for (let i = 0; i < 1000; i++) follower.follow(new Float32Array([value]), 16)
  }

  it('pops a band that rises clearly, even from a quiet source', () => {
    const follower = new SpectrumFollower(1)
    steady(follower, 0.05)
    expect(follower.follow(new Float32Array([0.3]), 16)[0]).toBeGreaterThan(0.8)
  })

  it('stays flat for a steady sound, a small wobble, and sound too faint to matter', () => {
    const follower = new SpectrumFollower(1)
    steady(follower, 0.5)
    expect(follower.out[0]).toBe(0)
    expect(follower.follow(new Float32Array([0.53]), 16)[0]).toBe(0)
    const faint = new SpectrumFollower(1)
    expect(faint.follow(new Float32Array([0.1]), 16)[0]).toBe(0)
  })

  it('never pushes inward', () => {
    const follower = new SpectrumFollower(1)
    steady(follower, 0.6)
    expect(follower.follow(new Float32Array([0]), 16)[0]).toBe(0)
  })
})

describe('BandSprings', () => {
  it('eases toward its target without a jump, barely overshoots, and settles', () => {
    const springs = new BandSprings(1)
    springs.step([1], 50)
    expect(springs.offsets[0]).toBeGreaterThan(0)
    expect(springs.offsets[0]).toBeLessThan(REACH * 0.5)
    let peak = 0
    for (let i = 0; i < 120; i++) {
      springs.step([1], 16)
      peak = Math.max(peak, springs.offsets[0])
    }
    expect(peak).toBeLessThan(REACH * 1.1)
    expect(springs.offsets[0]).toBeCloseTo(REACH, 3)
  })

  it('moves only the section whose band rose', () => {
    const springs = new BandSprings(3)
    for (let i = 0; i < 60; i++) springs.step([0, 1, 0], 16)
    expect(springs.offsets[0]).toBe(0)
    expect(springs.offsets[1]).toBeGreaterThan(REACH * 0.9)
    expect(springs.offsets[2]).toBe(0)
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
