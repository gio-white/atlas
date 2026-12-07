// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FLIP_MS, setClockStyle } from '@/lib/clockStyle'

import { ClockDigits } from './ClockDigits'

function cards(container: HTMLElement) {
  return [...container.querySelectorAll('.flip-card')].map((card) => card.getAttribute('data-top'))
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ClockDigits', () => {
  it('draws one flip card per digit by default, with the plain time for screen readers', () => {
    const { container } = render(<ClockDigits as="time" value="09:41" suffix="PM" />)
    expect(container.querySelector('time')).toHaveTextContent('09:41 PM')
    expect(cards(container)).toEqual(['0', '9', '4', '1'])
    expect(container.querySelectorAll('.flip-colon')).toHaveLength(1)
    expect(container.querySelector('.flip-flap')).toBeNull()
  })

  it('flips only the cards whose digit changed, then settles', () => {
    const { container, rerender } = render(<ClockDigits value="09:41" />)
    rerender(<ClockDigits value="09:42" />)
    const flaps = container.querySelectorAll('.flip-flap')
    expect(flaps).toHaveLength(1)
    expect(flaps[0]).toHaveAttribute('data-top', '1')
    expect(flaps[0]).toHaveAttribute('data-bottom', '2')
    act(() => vi.advanceTimersByTime(FLIP_MS))
    expect(container.querySelector('.flip-flap')).toBeNull()
    expect(cards(container)).toEqual(['0', '9', '4', '2'])
  })

  it('skips the animation when reduced motion is asked for', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
    const { container, rerender } = render(<ClockDigits value="5:00" />)
    rerender(<ClockDigits value="4:59" />)
    expect(container.querySelector('.flip-flap')).toBeNull()
    expect(cards(container)).toEqual(['0', '4', '5', '9'])
    vi.unstubAllGlobals()
  })

  it('follows the clock style set on this device', () => {
    const { container } = render(<ClockDigits value="25:00" />)
    expect(container.querySelector('[data-clock-style="flip"]')).not.toBeNull()
    act(() => setClockStyle('plain'))
    expect(container.querySelector('[data-clock-style="plain"]')).toHaveTextContent('25:00')
    expect(container.querySelector('.flip-card')).toBeNull()
  })
})

describe('ClockDigits position', () => {
  it('keeps the same cards when the hour loses a digit, so the face never shifts', () => {
    const { container, rerender } = render(<ClockDigits value="10:00" />)
    expect(container.querySelectorAll('.flip-card')).toHaveLength(4)
    rerender(<ClockDigits value="9:59" />)
    expect(container.querySelectorAll('.flip-card')).toHaveLength(4)
    expect(container.querySelector('.sr-only')).toHaveTextContent('9:59')
  })
})
