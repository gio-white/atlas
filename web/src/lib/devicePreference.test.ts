// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { devicePreference, readStored, writeStored } from './devicePreference'

const size = devicePreference('test-size', (stored) => (stored === 'large' ? 'large' : 'small'))
const place = devicePreference(
  'test-place',
  (stored): { x: number } => (stored === null ? { x: 0 } : JSON.parse(stored)),
  JSON.stringify,
)

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('devicePreference', () => {
  it('follows a change made here and in another tab', () => {
    const { result } = renderHook(() => size.use())
    expect(result.current).toBe('small')
    act(() => size.write('large'))
    expect(result.current).toBe('large')
    localStorage.setItem('test-size', 'small')
    act(() => void window.dispatchEvent(new Event('storage')))
    expect(result.current).toBe('small')
  })

  it('gives the same object until what is stored changes', () => {
    place.write({ x: 2 })
    expect(place.read()).toEqual({ x: 2 })
    expect(place.read()).toBe(place.read())
  })

  it('falls back when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    writeStored('test-size', 'large')
    expect(readStored('test-size')).toBeNull()
    expect(size.read()).toBe('small')
  })
})
