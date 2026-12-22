// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FullscreenButton } from '@/components/shell/FullscreenButton'
import {
  enterFocusFullscreen,
  exitFullscreen,
  leaveFocusFullscreen,
} from '@/components/shell/useFullscreen'

/** jsdom has no full screen: a small stand-in that goes in and out at once. */
function offerFullscreen(supported: boolean) {
  let shown: Element | null = null
  const change = (next: Element | null) => {
    shown = next
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    return Promise.resolve()
  }
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: supported })
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => shown })
  document.documentElement.requestFullscreen = vi.fn(() => change(document.documentElement))
  document.exitFullscreen = vi.fn(() => change(null))
}

describe('FullscreenButton', () => {
  beforeEach(() => offerFullscreen(true))
  afterEach(() => {
    exitFullscreen()
    cleanup()
  })

  it('puts the app in full screen and back, and says which it does', () => {
    render(<FullscreenButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }))
    expect(document.fullscreenElement).toBe(document.documentElement)
    fireEvent.click(screen.getByRole('button', { name: 'Leave full screen' }))
    expect(document.fullscreenElement).toBeNull()
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument()
  })

  it('answers to F, but not while you type or with a modifier', () => {
    render(
      <>
        <FullscreenButton />
        <input aria-label="Name" />
      </>,
    )
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'f' })
    fireEvent.keyDown(document.body, { key: 'f', metaKey: true })
    expect(document.fullscreenElement).toBeNull()
    fireEvent.keyDown(document.body, { key: 'f' })
    expect(document.fullscreenElement).not.toBeNull()
  })

  it('is not there where the browser has no full screen', () => {
    offerFullscreen(false)
    render(<FullscreenButton />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('leaving Focus gives the screen back only when Focus took it', () => {
    render(<FullscreenButton />)
    enterFocusFullscreen()
    leaveFocusFullscreen()
    expect(document.fullscreenElement).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }))
    enterFocusFullscreen()
    leaveFocusFullscreen()
    expect(document.fullscreenElement).not.toBeNull()
  })
})
