// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { longDateLabel } from '@/lib/dates'

import { MiniMonth, monthGrid } from './MiniMonth'

afterEach(cleanup)

describe('monthGrid', () => {
  it('starts on Monday and always has six weeks', () => {
    const weeks = monthGrid('2026-12-16') // 1 December 2026 is a Tuesday
    expect(weeks).toHaveLength(6)
    expect(weeks[0].cells.map((cell) => cell.day)).toEqual([null, 1, 2, 3, 4, 5, 6])
    expect(weeks[4].cells.map((cell) => cell.day)).toEqual([28, 29, 30, 31, null, null, null])
    expect(weeks[5].cells.every((cell) => cell.day === null)).toBe(true)
  })

  it('handles a month that starts on a Monday', () => {
    expect(monthGrid('2027-02-10')[0].cells[0].day).toBe(1)
  })
})

describe('MiniMonth', () => {
  it('marks today as an amber bead', () => {
    render(<MiniMonth today="2026-12-16" onOpen={() => {}} />)
    expect(screen.getByText('16')).toHaveAttribute('aria-current', 'date')
    expect(screen.getByText('16')).toHaveClass('bead')
    expect(screen.getByText('15')).not.toHaveAttribute('aria-current')
  })

  it("draws the shown day's month, highlights it, and opens the calendar on the day you press", () => {
    const onOpen = vi.fn()
    render(<MiniMonth today="2026-12-16" shown="2026-11-03" onOpen={onOpen} />)
    const month = screen.getByRole('figure')
    expect(month).toHaveAccessibleName(/2026/)
    expect(screen.getByRole('button', { name: longDateLabel('2026-11-03') })).toHaveClass(
      'glass-pill',
    )
    expect(screen.queryByRole('button', { current: 'date' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: longDateLabel('2026-11-20') }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenLastCalledWith('2026-11-20', expect.anything())
  })

  it('opens on the day Home shows from its heading and from anywhere else in the pane', () => {
    const onOpen = vi.fn()
    render(<MiniMonth today="2026-12-16" shown="2026-12-10" onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: /^Open the calendar/ }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenLastCalledWith('2026-12-10', expect.anything())
    fireEvent.click(screen.getByRole('figure'))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })
})
