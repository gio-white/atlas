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
    render(<MiniMonth today="2026-12-16" />)
    expect(screen.getByText('16')).toHaveAttribute('aria-current', 'date')
    expect(screen.getByText('16')).toHaveClass('glass-bead')
    expect(screen.getByText('15')).not.toHaveAttribute('aria-current')
  })

  it("draws the shown day's month, rings it, and passes the day you press", () => {
    const onPick = vi.fn()
    render(<MiniMonth today="2026-12-16" shown="2026-11-03" onPick={onPick} />)
    expect(screen.getByRole('figure')).toHaveAccessibleName(/2026/)
    const shown = screen.getByRole('button', { pressed: true })
    expect(shown).toHaveTextContent('3')
    expect(shown).toHaveClass('ring-1')
    expect(screen.queryByRole('button', { current: 'date' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: longDateLabel('2026-11-20') }))
    expect(onPick).toHaveBeenCalledWith('2026-11-20')
  })

  it('passes an empty day for today, meaning back to today', () => {
    const onPick = vi.fn()
    render(<MiniMonth today="2026-12-16" onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { current: 'date' }))
    expect(onPick).toHaveBeenCalledWith('')
  })
})
