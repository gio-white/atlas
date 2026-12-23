import { describe, expect, it } from 'vitest'

import { brandTones } from './brand'
import {
  approach,
  BREATH_MS,
  FOLLOWING_TONES,
  LevelFollower,
  loudness,
  mixRgb,
  orbGlow,
  orbPace,
  orbPixelRatio,
  orbScale,
  orbState,
  orbTones,
  parseHex,
  RESULT_TONES,
  rms,
  THINKING_TONES,
  VOICE_TONES,
} from './glassOrb'

const BRAND = brandTones('peach')

describe('orbState and orbTones', () => {
  it('rests in a greyed form of your colour, plays in the colour itself, follows a tab in green, and listens in cyan-blue', () => {
    expect(orbState(false, 'idle')).toBe('idle')
    expect(orbState(true, 'idle')).toBe('audio')
    expect(orbState(true, 'listening')).toBe('voice')
    expect(orbTones('idle', 'idle', BRAND)).toBe(BRAND.idle)
    expect(orbTones('audio', 'idle', BRAND)).toBe(BRAND.audio)
    expect(orbTones('audio', 'idle', BRAND, true)).toBe(FOLLOWING_TONES)
    expect(orbTones('voice', 'listening', BRAND, true)).toBe(VOICE_TONES)
    expect(VOICE_TONES[0]).toBe('#38bdf8')
  })

  it('turns violet while Atlas works, then shows how it went', () => {
    expect(orbTones('voice', 'thinking', BRAND)).toBe(THINKING_TONES)
    expect(orbTones('voice', 'good', BRAND)).toBe(RESULT_TONES.good)
    expect(orbTones('voice', 'warn', BRAND)).toBe(RESULT_TONES.warn)
    expect(orbTones('voice', 'bad', BRAND)).toBe(RESULT_TONES.bad)
  })
})

describe('rms and loudness', () => {
  it('measures a sound and puts it on a hearing scale', () => {
    expect(rms([])).toBe(0)
    expect(rms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5)
    expect(loudness(0)).toBe(0)
    expect(loudness(10 ** (-60 / 20))).toBe(0)
    expect(loudness(10 ** (-6 / 20))).toBeCloseTo(1)
    expect(loudness(10 ** (-28 / 20))).toBeCloseTo(0.5)
    expect(loudness(1)).toBe(1)
  })
})

describe('LevelFollower', () => {
  it('swells softly and settles slowly, at any frame rate', () => {
    const follower = new LevelFollower()
    follower.follow(1, 300)
    expect(follower.value).toBeGreaterThan(0.8)
    follower.follow(0, 100)
    expect(follower.value).toBeGreaterThan(0.6)
    const a = new LevelFollower()
    const b = new LevelFollower()
    a.follow(1, 32)
    b.follow(1, 16)
    b.follow(1, 16)
    expect(a.value).toBeCloseTo(b.value)
  })
})

describe('orbScale', () => {
  it('breathes 1.0 → 1.03 over five seconds at rest', () => {
    expect(orbScale('idle', 0, 0, false)).toBeCloseTo(1)
    expect(orbScale('idle', 0, BREATH_MS / 2, false)).toBeCloseTo(1.03)
    expect(orbScale('idle', 0, BREATH_MS, false)).toBeCloseTo(1)
  })

  it('grows with the volume: 1 + level × 0.18', () => {
    expect(orbScale('audio', 1, 0, false)).toBeCloseTo(1.18)
    expect(orbScale('audio', 0.5, 0, false)).toBeCloseTo(1.09)
  })

  it('leans in a little while listening and grows with your voice', () => {
    expect(orbScale('voice', 0, 0, false)).toBeGreaterThan(1)
    expect(orbScale('voice', 1, 0, false)).toBeGreaterThan(orbScale('voice', 0, 0, false))
  })

  it('does not breathe with less motion, and grows a third as much', () => {
    expect(orbScale('idle', 0, BREATH_MS / 2, true)).toBe(1)
    expect(orbScale('audio', 1, 0, true)).toBeCloseTo(1.06)
  })
})

describe('orbPace and orbGlow', () => {
  it('quickens with sound and a louder voice, and never stops with less motion', () => {
    expect(orbPace('audio', 1, 'idle', false)).toBeGreaterThan(orbPace('audio', 0, 'idle', false))
    expect(orbPace('voice', 1, 'listening', false)).toBeGreaterThan(
      orbPace('audio', 1, 'idle', false),
    )
    expect(orbPace('idle', 0, 'idle', true)).toBeCloseTo(1 / 3)
    expect(orbPace('idle', 0, 'idle', true)).toBeGreaterThan(0)
  })

  it('glows more with sound, and pulses softly with less motion', () => {
    expect(orbGlow('audio', 1, 0, false)).toBeGreaterThan(orbGlow('idle', 0, 0, false))
    const glows = [0, 1250, 2500, 3750].map((t) => orbGlow('idle', 0, t, true))
    expect(Math.max(...glows) - Math.min(...glows)).toBeGreaterThan(0.05)
  })
})

describe('colours and easing', () => {
  it('parses and blends colours', () => {
    expect(parseHex('#f5b084')).toEqual([245, 176, 132])
    expect(parseHex('#fff')).toEqual([255, 255, 255])
    expect(mixRgb([0, 0, 0], [200, 100, 50], 0.5)).toEqual([100, 50, 25])
    expect(mixRgb([0, 0, 0], [200, 100, 50], 2)).toEqual([200, 100, 50])
  })

  it('eases toward a target the same at any frame rate', () => {
    const once = approach(0, 1, 40, 100)
    const twice = approach(approach(0, 1, 20, 100), 1, 20, 100)
    expect(once).toBeCloseTo(twice)
  })

  it('caps the pixel ratio at 2', () => {
    expect(orbPixelRatio(3)).toBe(2)
    expect(orbPixelRatio(1.5)).toBe(1.5)
    expect(orbPixelRatio(undefined)).toBe(1)
  })
})
