import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  elapsedLabel,
  encodeWav,
  mixDown,
  problemFromError,
  VoiceRecording,
  voiceBlocker,
} from './voice'

describe('voice helpers', () => {
  it('encodes 16 kHz mono 16-bit WAV', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]))
    const view = new DataView(wav.buffer)
    const text = (offset: number) => String.fromCharCode(...wav.slice(offset, offset + 4))
    expect(text(0)).toBe('RIFF')
    expect(text(8)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(8)
    expect(wav.length).toBe(52)
    expect(view.getInt16(46, true)).toBe(0x7fff)
    expect(view.getInt16(48, true)).toBe(-0x8000)
  })

  it('mixes channels down by averaging', () => {
    expect(Array.from(mixDown([new Float32Array([1, 0]), new Float32Array([0, 0])]))).toEqual([
      0.5, 0,
    ])
  })

  it('says what blocks recording', () => {
    const ok = { isSecureContext: true, hasMediaDevices: true, hasRecorder: true }
    expect(voiceBlocker(ok)).toBeNull()
    expect(voiceBlocker({ ...ok, isSecureContext: false })).toBe('insecure')
    expect(voiceBlocker({ ...ok, hasRecorder: false })).toBe('unsupported')
    expect(problemFromError(new DOMException('no', 'NotAllowedError'))).toBe('denied')
    expect(problemFromError(new DOMException('no', 'NotFoundError'))).toBe('no-mic')
    expect(problemFromError(new Error('x'))).toBe('failed')
  })

  it('shows elapsed time as m:ss', () => {
    expect(elapsedLabel(7400)).toBe('0:07')
    expect(elapsedLabel(83_000)).toBe('1:23')
  })
})

describe('VoiceRecording', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lets go of the microphone when recording cannot start', async () => {
    const track = { stop: vi.fn() }
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) },
    })
    vi.stubGlobal(
      'MediaRecorder',
      class {
        constructor() {
          throw new Error('no format')
        }
      },
    )
    await expect(VoiceRecording.start()).rejects.toThrow('no format')
    expect(track.stop).toHaveBeenCalledOnce()
  })
})
