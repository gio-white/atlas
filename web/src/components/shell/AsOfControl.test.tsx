// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getDays: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))
vi.mock('@/lib/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/utils')>()),
  todayIso: () => '2026-12-22',
}))

import { HEAT_STORAGE_KEY } from '@/lib/calendar'
import { longDateLabel } from '@/lib/dates'
import { forgetViews } from '@/lib/viewCache'

import { AsOfControl } from './AsOfControl'

const SLEPT = {
  day: '2026-12-10',
  sessions_kept: 0,
  sessions_total: 0,
  sessions_planned: 0,
  session_minutes: 0,
  tasks_completed: 0,
  habits_done: 0,
  habits_total: 0,
  sleep_minutes: 432,
  screen_good: 0,
  screen_neutral: 0,
  screen_bad: 0,
  titles_finished: 0,
}

beforeEach(() => {
  // Radix's popper watches its anchor's size, which jsdom cannot.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  window.localStorage.clear()
  forgetViews()
  api.getDays.mockResolvedValue([SLEPT])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function open(asOf = '2026-12-22') {
  const onChange = vi.fn()
  const onOpenCalendar = vi.fn()
  render(<AsOfControl asOf={asOf} onChange={onChange} onOpenCalendar={onOpenCalendar} />)
  const date = screen.getByRole('button', { name: /another date/ })
  fireEvent.click(date)
  return { onChange, onOpenCalendar, date, pane: screen.getByRole('dialog', { name: 'Calendar' }) }
}

const day = (pane: HTMLElement, iso: string) =>
  within(pane).getByRole('button', { name: new RegExp(`^${longDateLabel(iso)}`) })

describe('AsOfControl', () => {
  it('opens a small calendar on the day shown, and shows the day you press', async () => {
    const { pane, onChange } = open()
    expect(within(pane).getByText('December 2026')).toBeInTheDocument()
    expect(day(pane, '2026-12-22')).toHaveAttribute('aria-current', 'date')
    expect(day(pane, '2026-12-22')).toHaveFocus()

    fireEvent.click(within(pane).getByRole('button', { name: 'Previous month' }))
    fireEvent.click(day(pane, '2026-11-05'))
    expect(onChange).toHaveBeenCalledWith('2026-11-05')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('goes back to today', () => {
    const { pane, onChange } = open('2026-11-05')
    expect(within(pane).getByText('November 2026')).toBeInTheDocument()
    fireEvent.click(within(pane).getByRole('button', { name: 'Today' }))
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('grows into the large calendar on the month shown', () => {
    const { pane, date, onChange, onOpenCalendar } = open()
    fireEvent.click(within(pane).getByRole('button', { name: 'Next month' }))
    fireEvent.click(within(pane).getByRole('button', { name: 'Open calendar' }))
    expect(onOpenCalendar).toHaveBeenCalledWith('2027-01-22', expect.anything())
    expect(onChange).not.toHaveBeenCalled()
    expect(date).toHaveFocus()
  })

  it('wears the heat map picked in the large calendar', async () => {
    window.localStorage.setItem(HEAT_STORAGE_KEY, 'sleep')
    const { pane } = open()
    await waitFor(() => expect(day(pane, '2026-12-10')).toHaveAttribute('data-level', '4'))
    expect(within(pane).getByText('7h 12m asleep on average, over 1 night')).toBeInTheDocument()
  })

  it('moves over the days with the arrow keys, onto the month they lead to', () => {
    const { pane } = open('2026-12-02')
    fireEvent.keyDown(day(pane, '2026-12-02'), { key: 'ArrowUp' })
    expect(within(pane).getByText('November 2026')).toBeInTheDocument()
    expect(day(pane, '2026-11-25')).toHaveFocus()
  })
})
