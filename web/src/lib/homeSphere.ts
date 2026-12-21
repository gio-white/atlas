/**
 * Home's orb: its settings on this device and the sound it follows. How it looks and moves is
 * `lib/glassOrb.ts`, the drawing `components/home/GlassOrb.tsx`. Sound is only measured, as
 * levels, in the browser: nothing is recorded, kept, or sent.
 */

import { useSyncExternalStore } from 'react'

import { AmbientPlayer, type AmbientSound, audio } from '@/lib/focusAudio'
import { rms } from '@/lib/glassOrb'
import { spectrumBands } from '@/lib/spectrum'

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
 * Plays and measures the sound the orb follows. One at a time: starting a source stops the last.
 * Each frame, `level()` gives how loud it is (RMS) and `bands()` its low, mid and high parts,
 * from a small analyser (256-point FFT), so the orb answers within a few milliseconds.
 */
export class SphereListener {
  private analyser: AnalyserNode | null = null
  private bins: Uint8Array<ArrayBuffer> | null = null
  private samples: Float32Array<ArrayBuffer> | null = null
  private stream: MediaStream | null = null
  private streamNode: MediaStreamAudioSourceNode | null = null
  private player: AmbientPlayer | null = null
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
      this.analyser.fftSize = 256
      this.analyser.smoothingTimeConstant = 0.6
      this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
      this.samples = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4))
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

  /** How loud the sound is now, as RMS of the last few milliseconds; 0 when nothing plays. */
  level(): number {
    if (!this.active || this.analyser === null || this.samples === null) return 0
    this.analyser.getFloatTimeDomainData(this.samples)
    return rms(this.samples)
  }

  /** Fills `into` with the sound's bands (`spectrumBands`), 0 to 1; all 0 when nothing plays. */
  bands(into: Float32Array): void {
    if (!this.active || this.analyser === null || this.bins === null) {
      into.fill(0)
      return
    }
    this.analyser.getByteFrequencyData(this.bins)
    spectrumBands(this.bins, this.analyser.context.sampleRate / this.analyser.fftSize, into)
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
