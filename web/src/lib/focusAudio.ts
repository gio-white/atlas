/**
 * Sound for the focus space, all made in the browser with the Web Audio API: the end-of-block
 * chime and the ambient sounds of Focus → Music. No audio files and no streaming.
 */

export type AmbientSound = 'rain' | 'waves' | 'brown' | 'white'

export const AMBIENT_SOUNDS: readonly { id: AmbientSound; label: string }[] = [
  { id: 'rain', label: 'Rain' },
  { id: 'waves', label: 'Waves' },
  { id: 'brown', label: 'Deep noise' },
  { id: 'white', label: 'White noise' },
]

export type NoiseColour = 'white' | 'pink' | 'brown'

/**
 * Fills `out` with noise of one colour, values in about −1…1. White is flat; pink falls 3 dB an
 * octave (Paul Kellet's filter); brown falls 6 dB an octave (a leaky running sum).
 */
export function fillNoise(out: Float32Array, colour: NoiseColour, random = Math.random): void {
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let b3 = 0
  let b4 = 0
  let b5 = 0
  let b6 = 0
  let last = 0
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1
    if (colour === 'white') {
      out[i] = white
    } else if (colour === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
      b6 = white * 0.115926
    } else {
      last = (last + 0.02 * white) / 1.02
      out[i] = last * 3.5
    }
  }
}

/**
 * Makes `raw` (length + fade samples) loop without a click: the first `fade` samples blend from
 * the samples just past the end into the start, so the wrap from the last sample back to the
 * first is continuous.
 */
export function loopable(raw: Float32Array<ArrayBuffer>, fade: number): Float32Array<ArrayBuffer> {
  const length = raw.length - fade
  const out = raw.slice(0, length)
  for (let i = 0; i < fade; i++) {
    const t = i / fade
    out[i] = raw[length + i] * Math.sqrt(1 - t) + raw[i] * Math.sqrt(t)
  }
  return out
}

let context: AudioContext | null = null

/** The one shared audio context. Call it from a tap first: browsers start audio only then. */
export function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return null
  context ??= new AudioContext()
  if (context.state === 'suspended') void context.resume()
  return context
}

/** A soft three-note bell: the end of a timer block. */
export function playChime(volume = 0.5): void {
  const ctx = audio()
  if (ctx === null) return
  const start = ctx.currentTime + 0.05
  ;[1046.5, 1318.5, 1568].forEach((frequency, index) => {
    const at = start + index * 0.28
    for (const [ratio, level] of [
      [1, 1],
      [2.76, 0.25],
    ] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = frequency * ratio
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(volume * 0.3 * level, at + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 2.2)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 2.3)
    }
  })
}

const SOUND_COLOUR: Record<AmbientSound, NoiseColour> = {
  rain: 'pink',
  waves: 'brown',
  brown: 'brown',
  white: 'white',
}

function noiseBuffer(ctx: AudioContext, colour: NoiseColour): AudioBuffer {
  const seconds = 8
  const fade = Math.round(ctx.sampleRate * 0.5)
  const length = ctx.sampleRate * seconds
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(length + fade)
    fillNoise(raw, colour)
    buffer.copyToChannel(loopable(raw, fade), channel)
  }
  return buffer
}

/** One ambient sound playing at a time, with a smooth fade in, out, and on volume changes. */
export class AmbientPlayer {
  private master: GainNode | null = null
  private nodes: AudioScheduledSourceNode[] = []
  private buffers = new Map<NoiseColour, AudioBuffer>()
  private tap: AudioNode | null = null

  /** Also send the sound to `node` (an analyser), on top of the speakers. */
  setTap(node: AudioNode | null): void {
    if (this.master !== null && this.tap !== null) this.master.disconnect(this.tap)
    this.tap = node
    if (this.master !== null && node !== null) this.master.connect(node)
  }

  get playing(): boolean {
    return this.master !== null
  }

  play(sound: AmbientSound, volume: number): void {
    const ctx = audio()
    if (ctx === null) return
    this.stop()
    const master = ctx.createGain()
    master.gain.setValueAtTime(0, ctx.currentTime)
    master.gain.setTargetAtTime(volume, ctx.currentTime, 0.4)
    master.connect(ctx.destination)
    if (this.tap !== null) master.connect(this.tap)
    this.master = master

    const colour = SOUND_COLOUR[sound]
    let buffer = this.buffers.get(colour)
    if (buffer === undefined) {
      buffer = noiseBuffer(ctx, colour)
      this.buffers.set(colour, buffer)
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    this.nodes.push(source)

    const filter = (type: BiquadFilterType, frequency: number) => {
      const node = ctx.createBiquadFilter()
      node.type = type
      node.frequency.value = frequency
      return node
    }
    const level = ctx.createGain()

    if (sound === 'rain') {
      level.gain.value = 0.9
      source.connect(filter('highpass', 400)).connect(filter('lowpass', 7000)).connect(level)
    } else if (sound === 'waves') {
      // Brown noise swelling and falling about every 11 seconds.
      level.gain.value = 0.55
      const lfo = ctx.createOscillator()
      const depth = ctx.createGain()
      lfo.frequency.value = 0.09
      depth.gain.value = 0.45
      lfo.connect(depth).connect(level.gain)
      lfo.start()
      this.nodes.push(lfo)
      source.connect(filter('lowpass', 900)).connect(level)
    } else if (sound === 'brown') {
      level.gain.value = 0.8
      source.connect(filter('lowpass', 1200)).connect(level)
    } else {
      level.gain.value = 0.22
      source.connect(filter('lowpass', 9000)).connect(level)
    }
    level.connect(master)
    source.start()
  }

  setVolume(volume: number): void {
    const ctx = audio()
    if (ctx === null || this.master === null) return
    this.master.gain.setTargetAtTime(volume, ctx.currentTime, 0.1)
  }

  stop(): void {
    const ctx = context
    const master = this.master
    const nodes = this.nodes
    this.master = null
    this.nodes = []
    if (ctx === null || master === null) return
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.15)
    for (const node of nodes) node.stop(ctx.currentTime + 0.8)
    setTimeout(() => master.disconnect(), 900)
  }
}
