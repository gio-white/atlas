// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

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
  it('marks today', () => {
    render(<MiniMonth today="2026-12-16" />)
    expect(screen.getByText('16')).toHaveAttribute('aria-current', 'date')
    expect(screen.getByText('15')).not.toHaveAttribute('aria-current')
  })
})
