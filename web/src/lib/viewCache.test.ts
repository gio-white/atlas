// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { forgetViews, keepView, peekView, useRememberedView } from './viewCache'

afterEach(() => forgetViews())

describe('viewCache', () => {
  it('keeps the newest 64 views', () => {
    for (let i = 0; i < 70; i++) keepView(`v${i}`, i)
    expect(peekView('v0')).toBeNull()
    expect(peekView('v69')).toBe(69)
  })

  it('opens on the remembered view', () => {
    keepView('sleep:a', { hours: 7 })
    const { result } = renderHook(() => useRememberedView<{ hours: number }>('sleep:a'))
    expect(result.current[0]).toEqual({ hours: 7 })
  })

  it('keeps the last value shown when the new key has nothing remembered', () => {
    const { result, rerender } = renderHook(({ k }) => useRememberedView<number>(k), {
      initialProps: { k: 'a' },
    })
    expect(result.current[0]).toBeNull()
    act(() => result.current[1](1))
    rerender({ k: 'b' })
    expect(result.current[0]).toBe(1)
    keepView('c', 3)
    rerender({ k: 'c' })
    expect(result.current[0]).toBe(3)
    act(() => result.current[1](4))
    expect(peekView('c')).toBe(4)
  })

  it('keeps a late answer for a view you have left without showing it', () => {
    const { result, rerender } = renderHook(({ k }) => useRememberedView<string>(k), {
      initialProps: { k: 'monday' },
    })
    const answerMonday = result.current[1]
    rerender({ k: 'tuesday' })
    act(() => result.current[1]('tuesday’s'))
    act(() => answerMonday('monday’s'))
    expect(result.current[0]).toBe('tuesday’s')
    expect(peekView('monday')).toBe('monday’s')
  })
})
