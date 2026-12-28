// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DayDetail, DayFigures } from '@/lib/api'

const api = vi.hoisted(() => ({ getDays: vi.fn(), getDay: vi.fn() }))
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

import { CalendarDialog } from './CalendarDialog'

function figures(day: string, values: Partial<DayFigures> = {}): DayFigures {
  return {
    day,
    sessions_kept: 0,
    sessions_total: 0,
    sessions_planned: 0,
    session_minutes: 0,
    tasks_completed: 0,
    habits_done: 0,
    habits_total: 0,
    sleep_minutes: null,
    screen_good: 0,
    screen_neutral: 0,
    screen_bad: 0,
    titles_finished: 0,
    ...values,
  }
}

function detail(day: string, values: Partial<DayDetail> = {}): DayDetail {
  return {
    figures: figures(day),
    bed_offset: null,
    wake_offset: null,
    habits: [],
    sessions: [],
    tasks_completed: [],
    tasks_due: [],
    milestones_completed: [],
    titles_finished: [],
    ...values,
  }
}

const SLEPT = figures('2026-12-10', { sleep_minutes: 432, habits_done: 1, habits_total: 2 })

beforeEach(() => {
  window.localStorage.clear()
  forgetViews()
  api.getDays.mockResolvedValue([SLEPT])
  api.getDay.mockImplementation(async (day: string) =>
    day === SLEPT.day
      ? detail(day, {
          figures: SLEPT,
          bed_offset: -20,
          wake_offset: 420,
          habits: [
            { slug: 'read', name: 'Read', status: 'done' },
            { slug: 'run', name: 'Run', status: 'not_done' },
          ],
          tasks_completed: ['Pay rent'],
        })
      : detail(day),
  )
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function open(day = '2026-12-22', place = 'Home') {
  const onShow = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter>
      <CalendarDialog open day={day} place={place} from={null} onClose={onClose} onShow={onShow} />
    </MemoryRouter>,
  )
  return { onShow, onClose, dialog: screen.getByRole('dialog') }
}

/** A day's button on the page shown (one leaving may still be fading out). */
function dayButton(day: string) {
  const all = document.querySelectorAll<HTMLElement>(`[role="dialog"] [data-day="${day}"]`)
  return all[all.length - 1]
}

describe('CalendarDialog', () => {
  it('opens on the day it is given, with today marked, and moves by month and year', () => {
    const { dialog } = open()
    expect(dialog).toHaveAccessibleName('December 2026')
    expect(dayButton('2026-12-22')).toHaveAttribute('aria-current', 'date')
    expect(dayButton('2026-12-22')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Next month' }))
    expect(dialog).toHaveAccessibleName('January 2027')
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Year' }))
    expect(dialog).toHaveAccessibleName('2027')
    expect(api.getDays).toHaveBeenLastCalledWith('2027-01-01', '2027-12-31')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Previous year' }))
    expect(dialog).toHaveAccessibleName('2026')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'March' }).slice(-1)[0])
    expect(dialog).toHaveAccessibleName('March 2026')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Today' }))
    expect(dialog).toHaveAccessibleName('December 2026')
  })

  it('colours the days by the measure you pick and remembers it', async () => {
    const { dialog } = open()
    await waitFor(() => expect(api.getDays).toHaveBeenCalledWith('2026-10-26', '2027-02-07'))
    expect(dayButton('2026-12-10')).not.toHaveAttribute('data-level')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sleep' }))
    await waitFor(() => expect(dayButton('2026-12-10')).toHaveAttribute('data-level', '4'))
    expect(dayButton('2026-12-10')).toHaveTextContent('7h 12m')
    expect(dayButton('2026-12-10')).toHaveAccessibleName(
      `${longDateLabel('2026-12-10')}, 7h 12m asleep`,
    )
    expect(dayButton('2026-12-11')).not.toHaveAttribute('data-level')
    expect(within(dialog).getByText('7h 12m asleep on average, over 1 night')).toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: 'What the colours mean' })).toHaveTextContent(
      '8h+',
    )
    expect(window.localStorage.getItem(HEAT_STORAGE_KEY)).toBe('sleep')
  })

  it('shows what the day you press holds, and Home as of it', async () => {
    const { dialog, onShow } = open()
    expect(await within(dialog).findByText('Nothing recorded on this day.')).toBeInTheDocument()

    fireEvent.click(dayButton('2026-12-10'))
    const panel = within(dialog).getByRole('complementary', { name: 'Chosen day' })
    expect(await within(panel).findByText('In bed 23:40, up 07:00')).toBeInTheDocument()
    expect(within(panel).getByText('12 days ago')).toBeInTheDocument()
    expect(within(panel).getByText('1 of 2')).toBeInTheDocument()
    expect(within(panel).getByText('Pay rent')).toBeInTheDocument()
    expect(within(panel).queryByText('Screen time')).toBeNull()
    expect(within(panel).getByRole('link', { name: 'Habits' })).toHaveAttribute(
      'href',
      '/habits?on=2026-12-10',
    )
    fireEvent.click(within(panel).getByRole('button', { name: 'Show Home on this day' }))
    expect(onShow).toHaveBeenCalledWith('2026-12-10')
  })

  it('names the section it was opened over on the button that shows it', () => {
    const { dialog, onShow } = open('2026-12-22', 'Habits')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show Habits for today' }))
    expect(onShow).toHaveBeenCalledWith('')
  })

  it('marks the chosen day with the glass pill of the tabs', () => {
    open()
    expect(within(dayButton('2026-12-22')).getByTestId('morph-pill')).toBeInTheDocument()
    fireEvent.click(dayButton('2026-12-10'))
    expect(within(dayButton('2026-12-10')).getByTestId('morph-pill')).toBeInTheDocument()
    expect(within(dayButton('2026-12-22')).queryByTestId('morph-pill')).toBeNull()
  })

  it('moves the chosen day with the arrow keys, onto the month it is in', () => {
    const { dialog } = open('2026-12-02')
    fireEvent.keyDown(dayButton('2026-12-02'), { key: 'ArrowUp' })
    expect(dialog).toHaveAccessibleName('November 2026')
    expect(dayButton('2026-11-25')).toHaveFocus()
    fireEvent.keyDown(dayButton('2026-11-25'), { key: 'PageDown' })
    expect(dialog).toHaveAccessibleName('December 2026')
    expect(dayButton('2026-12-25')).toHaveFocus()
  })

  it('says so when the days cannot be read', async () => {
    api.getDays.mockRejectedValue(new Error('down'))
    const { dialog } = open()
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t load these days')
  })
})
