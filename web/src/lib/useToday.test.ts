// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useToday } from './useToday'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 23, 23, 59, 0))
})
afterEach(() => vi.useRealTimers())

describe('useToday', () => {
  it('turns over at midnight, night after night', () => {
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-12-23')
    act(() => vi.advanceTimersByTime(61_000))
    expect(result.current).toBe('2026-12-24')
    act(() => vi.advanceTimersByTime(24 * 60 * 60_000))
    expect(result.current).toBe('2026-12-25')
  })

  it('catches up when the tab comes back after the computer slept', () => {
    const { result } = renderHook(() => useToday())
    vi.setSystemTime(new Date(2026, 11, 26, 8, 0, 0))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current).toBe('2026-12-26')
  })
})
