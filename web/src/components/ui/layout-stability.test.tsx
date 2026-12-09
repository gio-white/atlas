// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StableSwap } from './stable-swap'
import { StatusToast } from './status-toast'

describe('StableSwap', () => {
  it('keeps every view laid out and hides all but the active one', () => {
    const { container, rerender } = render(
      <StableSwap active="day" views={{ day: <p>Day view</p>, week: <p>Week view</p> }} />,
    )
    const day = container.querySelector('[data-view="day"]')
    const week = container.querySelector('[data-view="week"]')
    expect(day).not.toHaveAttribute('aria-hidden')
    expect(week).toHaveAttribute('aria-hidden', 'true')
    expect(week).toHaveClass('invisible')

    rerender(<StableSwap active="week" views={{ day: <p>Day view</p>, week: <p>Week view</p> }} />)
    expect(day).toHaveAttribute('aria-hidden', 'true')
    expect(week).not.toHaveAttribute('aria-hidden')
    expect(screen.getByText('Day view')).toBeInTheDocument()
  })
})

describe('StatusToast', () => {
  afterEach(() => {
    vi.useRealTimers()
    cleanup()
  })

  it('announces a message in an always-mounted live region, then fades it', () => {
    vi.useFakeTimers()
    const { container, rerender } = render(<StatusToast message={null} />)
    const region = container.querySelector('[aria-live="polite"]')
    expect(region).toBeEmptyDOMElement()

    rerender(<StatusToast message="Session cancelled." />)
    const toast = screen.getByText('Session cancelled.')
    expect(toast).toHaveClass('opacity-100')

    act(() => vi.advanceTimersByTime(5000))
    expect(toast).toHaveClass('opacity-0')
  })
})
