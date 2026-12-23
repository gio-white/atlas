/**
 * Voice capture in the browser: record from the microphone, then turn the recording into
 * 16 kHz mono WAV, the one format every local speech server reads, before it is sent. Doing the
 * conversion here keeps the laptop free of ffmpeg and makes the upload small (32 kB a second).
 */

import { spectrumBands } from '@/lib/spectrum'

const SPEECH_RATE = 16000
/** A capture is a thought, not a meeting: recording stops by itself after five minutes. */
export const MAX_RECORDING_MS = 5 * 60 * 1000

export type VoiceProblem = 'insecure' | 'unsupported' | 'denied' | 'no-mic' | 'failed'

export const VOICE_PROBLEMS: Record<VoiceProblem, string> = {
  insecure:
    'The microphone only works on a secure address. Open Atlas at localhost, or over HTTPS (tailscale serve).',
  unsupported: "This browser can't record audio.",
  denied: "Atlas can't use the microphone. Allow it in the browser's site settings.",
  'no-mic': 'No microphone was found.',
  failed: "Couldn't record. Try again.",
}

/** What stands in the way of recording here, before asking for the microphone. */
export function voiceBlocker(env: {
  isSecureContext: boolean
  hasMediaDevices: boolean
  hasRecorder: boolean
}): VoiceProblem | null {
  if (!env.isSecureContext) return 'insecure'
  if (!env.hasMediaDevices || !env.hasRecorder) return 'unsupported'
  return null
}

export function problemFromError(error: unknown): VoiceProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-mic'
  return 'failed'
}

/** "0:07", "1:23": the recording's length while it runs. */
export function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Mixes channels down to one by averaging them. */
export function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const length = Math.min(...channels.map((channel) => channel.length))
  const mixed = new Float32Array(length)
  for (const channel of channels) {
    for (let i = 0; i < length; i++) mixed[i] += channel[i] / channels.length
  }
  return mixed
}

/** Encodes mono samples (-1 to 1) as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, rate = SPEECH_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return bytes
}

/** Decodes what MediaRecorder made (WebM/Opus, MP4/AAC) and resamples it to 16 kHz mono WAV. */
export async function toSpeechWav(recording: Blob): Promise<{ wav: Blob; seconds: number }> {
  const context = new AudioContext()
  let decoded: AudioBuffer
  try {
    decoded = await context.decodeAudioData(await recording.arrayBuffer())
  } finally {
    void context.close()
  }
  const length = Math.max(1, Math.ceil(decoded.duration * SPEECH_RATE))
  const offline = new OfflineAudioContext(1, length, SPEECH_RATE)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  const samples = mixDown([rendered.getChannelData(0)])
  const wav = encodeWav(samples)
  return {
    wav: new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }),
    seconds: decoded.duration,
  }
}

/** One recording from start to stop, with a live input level for the meter. */
export class VoiceRecording {
  private chunks: Blob[] = []
  private analyser: AnalyserNode
  private levels: Uint8Array<ArrayBuffer>
  private bins: Uint8Array<ArrayBuffer>
  private stream: MediaStream
  private recorder: MediaRecorder
  private context: AudioContext
  private constructor(stream: MediaStream, recorder: MediaRecorder, context: AudioContext) {
    this.stream = stream
    this.recorder = recorder
    this.context = context
    this.analyser = context.createAnalyser()
    this.analyser.fftSize = 8192
    this.analyser.smoothingTimeConstant = 0.7
    this.levels = new Uint8Array(new ArrayBuffer(this.analyser.fftSize))
    this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    context.createMediaStreamSource(stream).connect(this.analyser)
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) this.chunks.push(event.data)
    })
  }

  static async start(): Promise<VoiceRecording> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    try {
      const recording = new VoiceRecording(stream, new MediaRecorder(stream), new AudioContext())
      recording.recorder.start()
      return recording
    } catch (error) {
      // Nothing holds the stream yet, so nothing else would let go of the microphone.
      for (const track of stream.getTracks()) track.stop()
      throw error
    }
  }

  /** Loudness now, from 0 (silence) to 1. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.levels)
    let peak = 0
    for (const value of this.levels) peak = Math.max(peak, Math.abs(value - 128))
    return Math.min(1, peak / 64)
  }

  /** Your voice now in `into.length` bands (`spectrumBands`), each 0 to 1. */
  spectrum(into: Float32Array): void {
    this.analyser.getByteFrequencyData(this.bins)
    spectrumBands(this.bins, this.context.sampleRate / this.analyser.fftSize, into)
  }

  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      this.recorder.addEventListener(
        'stop',
        () => {
          this.release()
          resolve(new Blob(this.chunks, { type: this.recorder.mimeType || 'audio/webm' }))
        },
        { once: true },
      )
      this.recorder.stop()
    })
  }

  cancel(): void {
    if (this.recorder.state !== 'inactive') this.recorder.stop()
    this.release()
  }

  private release(): void {
    for (const track of this.stream.getTracks()) track.stop()
    void this.context.close().catch(() => undefined)
  }
}
