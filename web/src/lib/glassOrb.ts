/**
 * The liquid glass orb: the pure numbers behind how it looks and moves. The drawing is
 * `components/orb/GlassOrb.tsx`; the sound it follows is `SphereListener` (`homeSphere.ts`)
 * and the header's voice capture (`voiceSignal.ts`). Sound is only measured, as levels, in the
 * browser: nothing is recorded, kept, or sent.
 */

import type { VoicePhase } from '@/lib/voiceSignal'

/** What the orb is doing: resting, following a sound, or following the header's Speak. */
export type OrbState = 'idle' | 'audio' | 'voice'

/** The parts of a sound the orb hears (low, mid, high): the first two move its two ribbons, the
 * last its shimmer. */
export const ORB_BANDS = 3

/** The orb's colours as `[main, counter]`: the ribbons run from one to the other. */
export type OrbTones = readonly [string, string]

/** The orb at rest and with a sound playing, in your colour (`brandTones`). */
export type BrandTones = { idle: OrbTones; audio: OrbTones }
/** Following an input, a tab or a screen: green, so it reads apart from Atlas's own sounds. */
export const FOLLOWING_TONES: OrbTones = ['#34d399', '#2896be']
/** Listening: luminous cyan-blue, the Speak button's colour. */
export const VOICE_TONES: OrbTones = ['#38bdf8', '#a5e8ff']
/** Atlas working on what you said. */
export const THINKING_TONES: OrbTones = ['#a78bfa', '#38bdf8']
/** The answer: done, kept for later, or failed. */
export const RESULT_TONES: Record<'good' | 'warn' | 'bad', OrbTones> = {
  good: ['#4ade80', '#38bdf8'],
  warn: ['#fbbf24', '#38bdf8'],
  bad: ['#f87171', '#38bdf8'],
}

/** The dusk blue beside an area's colour, while its menu shows that area. */
export const REST_COUNTER = '#6c7a96'

/** The orb's state for what plays and what the header's Speak is doing. */
export function orbState(playing: boolean, phase: VoicePhase): OrbState {
  if (phase !== 'idle') return 'voice'
  return playing ? 'audio' : 'idle'
}

/** The orb's colours say what it hears: your colour for Atlas's sounds, green for an input or a tab
 * (`following`), cyan-blue for your voice, violet while Atlas works on it. */
export function orbTones(
  state: OrbState,
  phase: VoicePhase,
  brand: BrandTones,
  following = false,
): OrbTones {
  if (state === 'idle') return brand.idle
  if (state === 'audio') return following ? FOLLOWING_TONES : brand.audio
  if (phase === 'thinking') return THINKING_TONES
  if (phase === 'good' || phase === 'warn' || phase === 'bad') return RESULT_TONES[phase]
  return VOICE_TONES
}

/** Root mean square of a stretch of samples (-1 … 1): how loud it is. */
export function rms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

/** Quieter than this (dBFS) counts as silence; this loud or louder counts as full. */
const QUIET_DB = -50
const FULL_DB = -6

/** A loudness (RMS) as 0 … 1 on a decibel scale, as hearing judges it. */
export function loudness(value: number): number {
  if (value <= 0) return 0
  const db = 20 * Math.log10(value)
  return clamp01((db - QUIET_DB) / (FULL_DB - QUIET_DB))
}

/**
 * Smooths a level so the orb swells softly and settles slowly: it rises with a ~140 ms time
 * constant and falls with ~620 ms, at any frame rate.
 */
export class LevelFollower {
  value = 0
  follow(target: number, elapsedMs: number): number {
    const tau = target > this.value ? 140 : 620
    this.value += (target - this.value) * (1 - Math.exp(-Math.max(0, elapsedMs) / tau))
    return this.value
  }
  reset(): void {
    this.value = 0
  }
}

/** One breath, resting, in milliseconds. */
export const BREATH_MS = 5000

/**
 * How large the orb is now, against its resting size. Resting it breathes 1.0 → 1.03 over five
 * seconds; with a sound it grows with the level (1 + level × 0.18); listening it leans in a
 * little and grows with your voice. With less motion asked for it does not breathe, and grows
 * a third as much.
 */
export function orbScale(state: OrbState, level: number, now: number, still: boolean): number {
  const breath = still ? 0 : 0.015 * (1 - Math.cos((2 * Math.PI * now) / BREATH_MS))
  const reach = still ? 1 / 3 : 1
  if (state === 'audio') return 1 + breath * 0.5 + clamp01(level) * 0.18 * reach
  if (state === 'voice') return 1 + 0.03 * reach + breath * 0.5 + clamp01(level) * 0.12 * reach
  return 1 + breath
}

/**
 * How fast the ribbons turn and ripple, as a multiple of their resting pace: louder sound and
 * a louder voice turn them faster; with less motion asked for, everything runs at a third.
 */
export function orbPace(state: OrbState, level: number, phase: VoicePhase, still: boolean) {
  let pace = 1
  if (state === 'audio') pace = 1.4 + level * 1.6
  if (state === 'voice') pace = phase === 'thinking' ? 2.6 : 1.6 + level * 3
  return still ? pace / 3 : pace
}

/**
 * The glow's strength, 0 … 1: soft at rest, fuller with sound. With less motion asked for the
 * orb shows life by a slow opacity pulse instead of moving much.
 */
export function orbGlow(state: OrbState, level: number, now: number, still: boolean): number {
  const base = state === 'idle' ? 0.6 : 0.75 + clamp01(level) * 0.25
  if (!still) return base
  return base * (0.85 + 0.15 * Math.sin((2 * Math.PI * now) / BREATH_MS))
}

/** A `#rrggbb` colour as numbers. */
export function parseHex(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value
  const n = Number.parseInt(full.slice(0, 6), 16)
  if (Number.isNaN(n)) return [136, 136, 136]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Blends two colours, `t` of the way from `a` to `b`. */
export function mixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const k = clamp01(t)
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/** `rgba(…)` for a colour and an opacity. */
export function rgba(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${clamp01(alpha).toFixed(3)})`
}

/**
 * Eases `from` toward `to` with a time constant of `tauMs`, at any frame rate: how the orb
 * cross-fades colours and lets its highlight follow the pointer.
 */
export function approach(from: number, to: number, elapsedMs: number, tauMs: number): number {
  return from + (to - from) * (1 - Math.exp(-Math.max(0, elapsedMs) / tauMs))
}

/** The canvas's pixel ratio: the screen's, but never above 2. */
export function orbPixelRatio(devicePixelRatio: number | undefined): number {
  return Math.min(2, Math.max(1, devicePixelRatio || 1))
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
