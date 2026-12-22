// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  createVoiceCapture: vi.fn(),
  getCapture: vi.fn(),
  warmCapture: vi.fn(),
}))
const voice = vi.hoisted(() => ({ start: vi.fn(), toSpeechWav: vi.fn() }))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))
vi.mock('@/lib/voice', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/voice')>()
  return {
    ...actual,
    toSpeechWav: voice.toSpeechWav,
    VoiceRecording: { start: voice.start },
  }
})

import { capture } from './testFixtures'
import { signalFor, VoiceButton } from './VoiceButton'

function renderButton() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <VoiceButton />
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('VoiceButton', () => {
  it('explains that the mic needs a secure address', () => {
    vi.stubGlobal('isSecureContext', false)
    renderButton()
    fireEvent.click(screen.getByRole('button', { name: 'Speak to Atlas' }))
    expect(screen.getByText(/only works on a secure address/)).toBeTruthy()
    expect(voice.start).not.toHaveBeenCalled()
  })

  it('records, sends, and reports the items', async () => {
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('MediaRecorder', class {})
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } })
    const recording = {
      level: () => 0.5,
      stop: vi.fn().mockResolvedValue(new Blob(['x'])),
      cancel: vi.fn(),
    }
    voice.start.mockResolvedValue(recording)
    voice.toSpeechWav.mockResolvedValue({ wav: new Blob(['wav']), seconds: 3.2 })
    const sent = capture({ status: 'recorded', source: 'voice', has_audio: true, items: [] })
    api.createVoiceCapture.mockResolvedValue(sent)
    // A model server that is down must not get in the way of recording.
    api.warmCapture.mockRejectedValue(new Error('down'))
    api.getCapture.mockResolvedValueOnce(
      capture({ status: 'parsing', source: 'voice', transcript_raw: 'buy milk', items: [] }),
    )
    api.getCapture.mockResolvedValue(capture({ source: 'voice' }))

    renderButton()
    fireEvent.click(screen.getByRole('button', { name: 'Speak to Atlas' }))
    expect(await screen.findByText('Listening')).toBeTruthy()
    expect(api.warmCapture).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Stop and send' }))

    expect(await screen.findByText('Turning speech into text…')).toBeTruthy()
    expect(api.createVoiceCapture).toHaveBeenCalledWith(expect.any(Blob), 3.2)
    expect(await screen.findByText('buy milk')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Got it: 1 to review.')).toBeTruthy(), {
      timeout: 3000,
    })
    expect(screen.getByRole('link', { name: 'Review in Inbox' })).toBeTruthy()
  })
})

describe('signalFor', () => {
  it("tells Home's sphere what the voice capture is doing", () => {
    expect(signalFor({ phase: 'idle' })).toBe('idle')
    expect(signalFor({ phase: 'starting' })).toBe('listening')
    expect(signalFor({ phase: 'recording', started: 0 })).toBe('listening')
    expect(signalFor({ phase: 'sending' })).toBe('thinking')
    expect(signalFor({ phase: 'done', text: 'Filed', tone: 'good' })).toBe('good')
    expect(signalFor({ phase: 'done', text: 'Oops', tone: 'bad' })).toBe('bad')
  })
})
