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

  it('opens on Clock and switches tools, remembering the last one', () => {
    renderFocus()
    expect(screen.getByRole('button', { name: 'Clock' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('time')?.textContent).toMatch(/\d{1,2}[:.]\d{2}/)
    fireEvent.click(screen.getByRole('button', { name: 'Timer' }))
    expect(screen.getByRole('timer', { name: 'Time left' })).toHaveTextContent('25:00')
    expect(localStorage.getItem(FOCUS_MODE_STORAGE_KEY)).toBe('timer')
  })

  it('runs a Pomodoro block and readies the break when it ends', () => {
    renderFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Timer' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByRole('timer', { name: 'Time left' })).toHaveTextContent('24:00')
    act(() => {
      vi.advanceTimersByTime(24 * 60_000)
    })
    expect(screen.getByText('Short break')).toBeInTheDocument()
    expect(screen.getByRole('timer', { name: 'Time left' })).toHaveTextContent('5:00')
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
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
