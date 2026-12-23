// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const sphere = vi.hoisted(() => ({ shareAudio: vi.fn() }))
vi.mock('@/lib/homeSphere', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/homeSphere')>()),
  ...sphere,
}))

import { followSource, playSound, stopSound, useOrbPlayer } from './orbPlayer'

describe('orbPlayer', () => {
  it('keeps a playing sound when another source does not start, so it can still be stopped', async () => {
    const { result } = renderHook(() => useOrbPlayer())
    act(() => playSound('rain'))
    sphere.shareAudio.mockRejectedValue(new Error('cancelled'))
    await act(() => followSource('share'))
    expect(result.current).toMatchObject({ playing: true, sound: 'rain', sourceName: null })
    expect(result.current.problem).toMatch(/Couldn’t get that sound/)
    act(() => stopSound())
    expect(result.current.playing).toBe(false)
  })
})
