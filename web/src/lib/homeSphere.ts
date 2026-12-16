/**
 * Home's point sphere: its settings on this device, the sound it follows, and the pure numbers
 * behind how it moves (sound bands, how it settles after a sound, where it sits as you scroll).
 * The drawing itself is `components/home/PointSphere.tsx`. Sound is only measured, as levels,
 * in the browser: nothing is recorded, kept, or sent.
 */

import { useSyncExternalStore } from 'react'

import { AmbientPlayer, type AmbientSound, audio } from '@/lib/focusAudio'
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

/** Loudness in three bands and overall, each 0 to 1. */
export interface Bands {
  level: number
  bass: number
  mid: number
  high: number
}

export const SILENCE: Bands = { level: 0, bass: 0, mid: 0, high: 0 }

/**
 * The average of `bins` (an analyser's byte spectrum, 0–255) in three bands: bass up to 250 Hz,
 * mid to 2 kHz, high to 8 kHz. `binHz` is the width of one bin (sample rate / fft size).
 */
export function bandsFrom(bins: ArrayLike<number>, binHz: number): Bands {
  const band = (from: number, to: number) => {
    const start = Math.max(1, Math.floor(from / binHz))
    const end = Math.min(bins.length, Math.floor(to / binHz))
    if (end <= start) return 0
    let sum = 0
    for (let i = start; i < end; i++) sum += bins[i]
    return sum / (end - start) / 255
  }
  const bass = band(20, 250)
  const mid = band(250, 2000)
  const high = band(2000, 8000)
  return { level: Math.min(1, bass * 0.5 + mid * 0.35 + high * 0.15), bass, mid, high }
}

/**
 * Keeps a quiet source and a loud one both moving the sphere, and makes it answer changes more
 * than a steady sound: each band is divided by its own recent peak, which falls slowly (about
 * 4 s to half), and 60% of the result is how far the band sits above its recent average (about
 * 1.5 s), so a beat pops while steady rain only hums. `peaks` and `means` are updated in place.
 */
export function normalise(bands: Bands, peaks: Bands, elapsedMs: number, means?: Bands): Bands {
  const fall = 0.5 ** (elapsedMs / 4000)
  const follow = 1 - Math.exp(-elapsedMs / 1500)
  const out = { ...SILENCE }
  for (const key of ['level', 'bass', 'mid', 'high'] as const) {
    peaks[key] = Math.max(bands[key], peaks[key] * fall, 0.08)
    const steady = Math.min(1, bands[key] / peaks[key])
    if (means === undefined) {
      out[key] = steady
      continue
    }
    means[key] += (bands[key] - means[key]) * follow
    const lift = Math.max(0, bands[key] - means[key]) / Math.max(0.04, peaks[key] * 0.4)
    out[key] = Math.min(1, steady * 0.4 + Math.min(1, lift) * 0.6)
  }
  return out
}

/** Moves `shown` toward `target`: quickly when it rises (a beat), slowly when it falls. */
export function settle(shown: number, target: number, elapsedMs: number): number {
  const ms = target > shown ? 60 : 320
  return shown + (target - shown) * (1 - Math.exp(-elapsedMs / ms))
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
  private peaks: Bands = { level: 0.08, bass: 0.08, mid: 0.08, high: 0.08 }
  private means: Bands = { ...SILENCE }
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
      this.analyser.fftSize = 1024
      this.analyser.smoothingTimeConstant = 0.6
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

  read(now: number): Bands {
    if (!this.active || this.analyser === null || this.bins === null) return SILENCE
    this.analyser.getByteFrequencyData(this.bins)
    const binHz = this.analyser.context.sampleRate / this.analyser.fftSize
    const elapsed = this.last === 0 ? 16 : Math.min(100, now - this.last)
    this.last = now
    return normalise(bandsFrom(this.bins, binHz), this.peaks, elapsed, this.means)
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
