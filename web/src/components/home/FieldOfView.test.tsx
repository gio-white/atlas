// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FieldOfView, followTilt, tiltFor } from './FieldOfView'

function mockMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('tiltFor', () => {
  it('is fully tilted at the top and flat once the field reaches the top of the screen', () => {
    expect(tiltFor(0, 520)).toBe(1)
    expect(tiltFor(448, 520)).toBe(0)
    expect(tiltFor(2000, 520)).toBe(0)
  })

  it('eases through the middle and never goes past its ends', () => {
    expect(tiltFor(224, 520)).toBeCloseTo(0.5)
    expect(tiltFor(-50, 520)).toBe(1)
    expect(tiltFor(50, 520)).toBeGreaterThan(0.9)
  })

  it('with less motion, holds the tilt and then goes flat without turning in between', () => {
    expect(tiltFor(0, 520, true)).toBe(1)
    expect(tiltFor(150, 520, true)).toBe(1)
    expect(tiltFor(250, 520, true)).toBe(0)
  })

  it('keeps a usable scroll range when the field starts near the top or far down', () => {
    expect(tiltFor(160, 100)).toBeCloseTo(0.5)
    expect(tiltFor(360, 2000)).toBeCloseTo(0.5)
  })
})

describe('followTilt', () => {
  it('moves part of the way each frame, more on a longer frame, and lands exactly', () => {
    const one = followTilt(1, 0, 16)
    expect(one).toBeGreaterThan(0.8)
    expect(one).toBeLessThan(1)
    expect(followTilt(1, 0, 64)).toBeLessThan(one)
    expect(followTilt(0.0005, 0, 16)).toBe(0)
  })
})

describe('FieldOfView', () => {
  it('turns the panels on wide screens that allow motion', () => {
    mockMatchMedia(true)
    const { container } = render(<FieldOfView>panels</FieldOfView>)
    expect(container.firstElementChild).toHaveAttribute('data-fov')
  })

  it('stays a flat grid on phones', () => {
    mockMatchMedia(false)
    const { container } = render(<FieldOfView>panels</FieldOfView>)
    expect(container.firstElementChild).not.toHaveAttribute('data-fov')
    expect(container.firstElementChild).toHaveTextContent('panels')
  })
})
