/**
 * Home's point sphere: its settings on this device, the sound it follows, and the pure numbers
 * behind how it moves (sound bands, how it settles after a sound, where it sits as you scroll).
 * The drawing itself is `components/home/PointSphere.tsx`. Sound is only measured, as levels,
 * in the browser: nothing is recorded, kept, or sent.
 */

import { useSyncExternalStore } from 'react'

import { AmbientPlayer, type AmbientSound, audio } from '@/lib/focusAudio'
import { SPECTRUM_BANDS, spectrumBands } from '@/lib/spectrum'
import type { VoicePhase } from '@/lib/voiceSignal'

/** Music follows a sound; Voice follows the header's voice capture. */
export type SphereMode = 'music' | 'voice'
/** Where Music hears from: Atlas's own sounds, an input on this computer, or a shared tab or screen. */
export type SphereSource = 'atlas' | 'input' | 'share'

export const SPHERE_SOURCES: readonly { id: SphereSource; label: string; hint: string }[] = [
  { id: 'atlas', label: 'Atlas sounds', hint: 'Rain, waves or noise, played here.' },
  {
    id: 'input',
    label: 'An input',
    hint: 'A microphone, or a loopback such as Stereo Mix or “Monitor of …” to follow what your computer plays.',
  },
  {
    id: 'share',
    label: 'A tab or screen',
    hint: 'Pick a tab or your screen and turn on its audio. Nothing is recorded.',
  },
]

export interface SphereSettings {
  /** Shown on Home at all (Settings → Appearance). */
  on: boolean
  mode: SphereMode
  source: SphereSource
  /** The input you picked last, if any. */
  deviceId: string | null
}

export const SPHERE_STORAGE_KEY = 'atlas-sphere'
export const DEFAULT_SPHERE: SphereSettings = {
  on: true,
  mode: 'music',
  source: 'atlas',
  deviceId: null,
}
const CHANGE_EVENT = 'atlas-sphere'

export function parseSphereSettings(raw: string | null): SphereSettings {
  if (raw === null) return DEFAULT_SPHERE
  try {
    const value = JSON.parse(raw) as Partial<SphereSettings>
    return {
      on: typeof value.on === 'boolean' ? value.on : DEFAULT_SPHERE.on,
      mode: value.mode === 'voice' ? 'voice' : 'music',
      source: SPHERE_SOURCES.some((s) => s.id === value.source)
        ? (value.source as SphereSource)
        : 'atlas',
      deviceId: typeof value.deviceId === 'string' ? value.deviceId : null,
    }
  } catch {
    return DEFAULT_SPHERE
  }
}

let cachedRaw: string | null | undefined
let cached: SphereSettings = DEFAULT_SPHERE

export function readSphereSettings(): SphereSettings {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(SPHERE_STORAGE_KEY)
  } catch {
    raw = null
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cached = parseSphereSettings(raw)
  }
  return cached
}

export function writeSphereSettings(change: Partial<SphereSettings>): void {
  const next = { ...readSphereSettings(), ...change }
  try {
    localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // private mode / disabled storage
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useSphereSettings(): SphereSettings {
  return useSyncExternalStore(subscribe, readSphereSettings, () => DEFAULT_SPHERE)
}

/**
 * Turns raw band loudness into how far each band's section should pop, 0 to 1. Only a clear
 * match pops: a band must rise well above its own average of the last ~1.5 s (measured against
 * its recent peak, which halves in about 4 s, so quiet sources still count) and be audible at
 * all. A steady sound such as rain, or a band that is merely present, stays flat.
 */
export class SpectrumFollower {
  private peaks: Float32Array
  private means: Float32Array
  readonly out: Float32Array
  constructor(count = SPECTRUM_BANDS) {
    this.peaks = new Float32Array(count).fill(0.08)
    this.means = new Float32Array(count)
    this.out = new Float32Array(count)
  }

  follow(raw: Float32Array, elapsedMs: number): Float32Array {
    const fall = 0.5 ** (elapsedMs / 4000)
    const keep = 1 - Math.exp(-elapsedMs / 1500)
    for (let i = 0; i < raw.length; i++) {
      this.peaks[i] = Math.max(raw[i], this.peaks[i] * fall, 0.08)
      this.means[i] += (raw[i] - this.means[i]) * keep
      const rise = (raw[i] - this.means[i]) / Math.max(0.05, this.peaks[i] * 0.5)
      const pop = raw[i] < POP_FLOOR ? 0 : (rise - POP_THRESHOLD) / (1 - POP_THRESHOLD)
      this.out[i] = Math.max(0, Math.min(1, pop))
    }
    return this.out
  }

  reset(): void {
    this.means.fill(0)
    this.out.fill(0)
  }
}

/** A band pops only past this share of its usual rise, and only when this loud (0–1). */
export const POP_THRESHOLD = 0.25
export const POP_FLOOR = 0.12

/** How stiff each section's spring is, and how much it is damped: smooth, barely overshooting. */
export const SPRING = { stiffness: 36, damping: 9 }
/** How far a section's middle pops out at full strength, as a share of the radius. */
export const REACH = 0.14

/**
 * One spring and damper per section: each offset is pulled toward its target and slowed by
 * damping, so a section eases out and settles back instead of jumping. Sections are
 * independent, so only the matched one moves. Steps in at most 1/60 s slices so a slow frame
 * never makes it unstable. `offsets` are shares of the radius.
 */
export class BandSprings {
  readonly offsets: Float32Array
  private speeds: Float32Array
  constructor(count = SPECTRUM_BANDS) {
    this.offsets = new Float32Array(count)
    this.speeds = new Float32Array(count)
  }

  step(targets: ArrayLike<number>, elapsedMs: number, strength = 1): Float32Array {
    let remaining = Math.min(elapsedMs, 100) / 1000
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 60)
      remaining -= dt
      for (let i = 0; i < this.offsets.length; i++) {
        const target = (targets[i] ?? 0) * REACH * strength
        const force =
          SPRING.stiffness * (target - this.offsets[i]) - SPRING.damping * this.speeds[i]
        this.speeds[i] += force * dt
        this.offsets[i] += this.speeds[i] * dt
      }
    }
    return this.offsets
  }
}

/** The sphere's sections: 12 rows from pole to pole, 12 columns around. */
export const SPHERE_ROWS = 12
export const SPHERE_COLS = 12
/**
 * Which band a section answers to. Sections are scattered over the pitches (step 67, which
 * shares no factor with 144, so every band has exactly one section), so neighbouring sections
 * hold far-apart pitches and a chord lights separate spots, not one patch.
 */
export function sectionBand(row: number, col: number): number {
  return ((row * SPHERE_COLS + col) * 67) % (SPHERE_ROWS * SPHERE_COLS)
}

/** The sphere's colours as `[core, edge]` CSS variable names, by mode and voice phase. */
export function sphereTones(mode: SphereMode, phase: VoicePhase): [string, string] {
  if (mode === 'music') return ['--accent', '--accent-strong']
  if (phase === 'thinking') return ['--sphere-think', '--voice']
  if (phase === 'good') return ['--good', '--voice']
  if (phase === 'warn') return ['--warn', '--voice']
  if (phase === 'bad') return ['--bad', '--voice']
  return ['--voice', '--cyan']
}

/**
 * How the sphere moves for a mode and phase: `calm` slows the turn and softens the breathing
 * (Voice waits more quietly than Music), `swirl` turns the points around the sphere (thinking).
 */
export function sphereMotion(mode: SphereMode, phase: VoicePhase): { calm: number; swirl: number } {
  if (mode === 'music') return { calm: 0, swirl: 0 }
  if (phase === 'thinking') return { calm: 0.3, swirl: 1 }
  if (phase === 'listening') return { calm: 0.2, swirl: 0 }
  return { calm: 1, swirl: 0 }
}

/** How far you scroll for the sphere to reach its docked place. */
export const DOCK_RANGE = 420
/** Its size when docked, against its size in the hero. */
export const DOCK_SCALE = 0.75

/**
 * Where the sphere sits for a page scrolled `scrollY` pixels: 0 in the hero, 1 docked (smaller,
 * further right, behind the cards). Eased at both ends so it glides; with less motion asked for
 * it jumps from one place to the other halfway.
 */
export function dockProgress(scrollY: number, lessMotion = false): number {
  const t = Math.min(1, Math.max(0, scrollY / DOCK_RANGE))
  if (lessMotion) return t < 0.5 ? 0 : 1
  return t * t * (3 - 2 * t)
}

/**
 * Plays and measures the sound Music follows. One at a time: starting a source stops the last.
 * `read()` gives its bands each frame (silence when nothing plays).
 */
export class SphereListener {
  private analyser: AnalyserNode | null = null
  private bins: Uint8Array<ArrayBuffer> | null = null
  private stream: MediaStream | null = null
  private streamNode: MediaStreamAudioSourceNode | null = null
  private player: AmbientPlayer | null = null
  private raw = new Float32Array(SPECTRUM_BANDS)
  private follower = new SpectrumFollower()
  private last = 0
  /** Called when a shared tab or input stops on its own (you ended sharing). */
  onEnded: (() => void) | null = null

  get active(): boolean {
    return this.stream !== null || (this.player?.playing ?? false)
  }

  private ensureAnalyser(): AnalyserNode | null {
    const ctx = audio()
    if (ctx === null) return null
    if (this.analyser === null) {
      this.analyser = ctx.createAnalyser()
      this.analyser.fftSize = 16384 // ~3 Hz bins, so even the low bands have their own
      this.analyser.smoothingTimeConstant = 0.7
      this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    }
    return this.analyser
  }

  playAtlas(sound: AmbientSound, volume: number): void {
    this.stop()
    const analyser = this.ensureAnalyser()
    if (analyser === null) return
    this.player ??= new AmbientPlayer()
    this.player.setTap(analyser)
    this.player.play(sound, volume)
  }

  /** Follows a stream from a microphone, loopback input or shared tab; never plays it back. */
  listen(stream: MediaStream): void {
    this.stop()
    const analyser = this.ensureAnalyser()
    const ctx = audio()
    if (analyser === null || ctx === null) return
    this.stream = stream
    this.streamNode = ctx.createMediaStreamSource(stream)
    this.streamNode.connect(analyser)
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (this.stream === stream) {
          this.stop()
          this.onEnded?.()
        }
      })
    }
  }

  /** How much each band should move now (see `SpectrumFollower`); all 0 when nothing plays. */
  read(now: number): Float32Array {
    if (!this.active || this.analyser === null || this.bins === null) {
      this.follower.reset()
      return this.follower.out
    }
    this.analyser.getByteFrequencyData(this.bins)
    const binHz = this.analyser.context.sampleRate / this.analyser.fftSize
    const elapsed = this.last === 0 ? 16 : Math.min(100, now - this.last)
    this.last = now
    spectrumBands(this.bins, binHz, this.raw)
    return this.follower.follow(this.raw, elapsed)
  }

  stop(): void {
    this.player?.stop()
    this.streamNode?.disconnect()
    this.streamNode = null
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
  }
}

/** Asks for a tab or screen with its audio; the picture is dropped at once. */
export async function shareAudio(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
  for (const track of stream.getVideoTracks()) {
    track.stop()
    stream.removeTrack(track)
  }
  if (stream.getAudioTracks().length === 0) throw new Error('no-audio')
  return stream
}

/** An input, as plainly as possible: no echo cancelling or noise removal, which flatten music. */
export function inputAudio(deviceId: string | null): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId === null ? {} : { deviceId: { exact: deviceId } }),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  })
}

/** The audio inputs on this computer; names show once you have allowed one. */
export async function audioInputs(): Promise<{ id: string; label: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((device) => device.kind === 'audioinput')
    .map((device, index) => ({ id: device.deviceId, label: device.label || `Input ${index + 1}` }))
}
