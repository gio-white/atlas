// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FOCUS_MODE_STORAGE_KEY } from '@/lib/focus'
import { FocusPage } from '@/pages/FocusPage'

function Where() {
  const { pathname } = useLocation()
  return <p>At {pathname}</p>
}

function renderFocus(from = '/habits') {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/focus', state: { from } }]}>
      <Routes>
        <Route path="/focus" element={<FocusPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('FocusPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    localStorage.clear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows the clock, with the tools that are not built yet turned off', () => {
    renderFocus()
    expect(screen.getByRole('button', { name: 'Clock' })).toHaveAttribute('aria-pressed', 'true')
    for (const name of ['Timer', 'Music', 'Image']) {
      expect(screen.getByRole('button', { name: `${name}, coming soon` })).toBeDisabled()
    }
    expect(document.querySelector('time')?.textContent).toMatch(/\d{1,2}[:.]\d{2}/)
    expect(localStorage.getItem(FOCUS_MODE_STORAGE_KEY)).toBeNull()
  })

  it('goes back to the page it was opened from on Exit and on Esc', () => {
    renderFocus('/habits')
    fireEvent.click(screen.getByRole('button', { name: 'Exit focus' }))
    expect(screen.getByText('At /habits')).toBeInTheDocument()
    cleanup()

    renderFocus('/quests')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByText('At /quests')).toBeInTheDocument()
  })

  it('fades the controls after a few quiet seconds and brings them back on a tap', () => {
    renderFocus()
    const controls = screen.getByRole('toolbar', { name: 'Focus controls' })
    expect(controls).toHaveClass('opacity-100')
    act(() => {
      vi.advanceTimersByTime(3100)
    })
    expect(controls).toHaveClass('opacity-0')
    fireEvent.pointerDown(window)
    expect(controls).toHaveClass('opacity-100')
  })
})
