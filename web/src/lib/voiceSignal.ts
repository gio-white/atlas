/**
 * What the header's voice capture is doing, for anything else on the page that wants to follow
 * it (Home's sphere): the phase, the live input level while it listens, and a way to start or
 * send a recording without reaching into the button. Nothing here records or stores audio.
 */

import { useSyncExternalStore } from 'react'

/** Listening while you speak, thinking while Atlas works on it, then how it went. */
export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'good' | 'warn' | 'bad'

/** Ask the Speak button to start a recording, or to send the one running. */
export const VOICE_TOGGLE_EVENT = 'atlas:voice-toggle'

let phase: VoicePhase = 'idle'
let levelSource: () => number = () => 0
let spectrumSource: ((into: Float32Array) => void) | null = null
const listeners = new Set<() => void>()

export function voicePhase(): VoicePhase {
  return phase
}

export function setVoicePhase(next: VoicePhase): void {
  if (next === phase) return
  phase = next
  for (const listener of listeners) listener()
}

/** The input level now, 0 to 1; 0 when nothing is listening. */
export function voiceLevel(): number {
  return phase === 'listening' ? levelSource() : 0
}

export function setVoiceLevelSource(source: (() => number) | null): void {
  levelSource = source ?? (() => 0)
}

/** Fills `into` with your voice's bands while listening; false (and `into` untouched) otherwise. */
export function voiceSpectrum(into: Float32Array): boolean {
  if (phase !== 'listening' || spectrumSource === null) return false
  spectrumSource(into)
  return true
}

export function setVoiceSpectrumSource(source: ((into: Float32Array) => void) | null): void {
  spectrumSource = source
}

export function subscribeVoice(onChange: () => void): () => void {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

export function useVoicePhase(): VoicePhase {
  return useSyncExternalStore(subscribeVoice, voicePhase, () => 'idle')
}

export function toggleVoice(): void {
  window.dispatchEvent(new Event(VOICE_TOGGLE_EVENT))
}
