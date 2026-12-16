// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  setVoiceLevelSource,
  setVoicePhase,
  subscribeVoice,
  toggleVoice,
  VOICE_TOGGLE_EVENT,
  voiceLevel,
  voicePhase,
} from './voiceSignal'

afterEach(() => {
  setVoicePhase('idle')
  setVoiceLevelSource(null)
})

describe('voiceSignal', () => {
  it('tells listeners when the phase changes, once per change', () => {
    const onChange = vi.fn()
    const stop = subscribeVoice(onChange)
    setVoicePhase('listening')
    setVoicePhase('listening')
    setVoicePhase('thinking')
    stop()
    setVoicePhase('good')
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(voicePhase()).toBe('good')
  })

  it('gives the input level only while listening', () => {
    setVoiceLevelSource(() => 0.7)
    expect(voiceLevel()).toBe(0)
    setVoicePhase('listening')
    expect(voiceLevel()).toBe(0.7)
  })

  it('asks the Speak button to start or send with an event', () => {
    const onToggle = vi.fn()
    window.addEventListener(VOICE_TOGGLE_EVENT, onToggle)
    toggleVoice()
    window.removeEventListener(VOICE_TOGGLE_EVENT, onToggle)
    expect(onToggle).toHaveBeenCalledOnce()
  })
})
