// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HabitDayRow, HabitsDay, HabitsSpanView } from '@/lib/api'
import { habit, MANUAL, READ, WAKE } from '@/pages/habits/testFixtures'

const api = vi.hoisted(() => ({
  getHabitsDay: vi.fn(),
  getHabitsSpan: vi.fn(),
  getHabitDetail: vi.fn(),
  listFreezes: vi.fn(),
  listHabits: vi.fn(),
  setHabitDay: vi.fn(),
  clearHabitDay: vi.fn(),
  createFreeze: vi.fn(),
  deleteFreeze: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { type HabitsToday, HabitsTodayBlock, loadHabitsToday } from './HabitsTodayBlock'

const RUN = habit('run', 'Physical activity', {
  rule: { ...MANUAL, frequency: 'times_a_week', times: 4 },
})

function row(h: typeof READ, result: Partial<HabitDayRow['result']>, rest: Partial<HabitDayRow>) {
  return {
    habit: h,
    result: { day: '2026-11-14', status: 'open', reason: null, value: null, ...result },
    streak: { count: 0, period: 'day' },
    progress: null,
    ...rest,
  } as HabitDayRow
}

const DAY: HabitsDay = {
  day: '2026-11-14',
  done: 2,
  total: 3,
  week: [],
  rows: [
    row(READ, { status: 'open' }, { streak: { count: 1, period: 'day' } }),
    row(WAKE, { status: 'done', value: 408 }, { streak: { count: 12, period: 'day' } }),
    row(
      RUN,
      { status: 'done' },
      {
        streak: { count: 3, period: 'week' },
        progress: { period: 'week', done: 2, target: 4 },
      },
    ),
  ],
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function renderBlock(habits: HabitsToday | null, onChanged = vi.fn(async () => {})) {
  render(
    <MemoryRouter initialEntries={['/?on=2026-11-14']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <HabitsTodayBlock habits={habits} search="on=2026-11-14" onChanged={onChanged} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
  return onChanged
}

const LOADED: HabitsToday = { view: DAY, freezes: [], hasHabits: true }

const WEEK_DAYS = Array.from({ length: 7 }, (_, i) => `2026-11-${String(9 + i).padStart(2, '0')}`)

const WEEK: HabitsSpanView = {
  span: 'week',
  as_of: '2026-11-14',
  start: '2026-11-09',
  end: '2026-11-15',
  rows: [READ, RUN].map((h) => ({
    habit: h,
    days: WEEK_DAYS.map((day) => ({
      day,
      status: day < '2026-11-14' ? 'done' : day === '2026-11-14' ? 'open' : 'upcoming',
      reason: null,
      value: null,
    })),
    streak: { count: 5, period: 'day' },
    progress: null,
    target: { period: 'day', done: 5, target: 7, expected: 5, left: 2, pace: 'on_track', extra: 0 },
    best_streak: 9,
    kept: { done: 5, target: 6, share: 5 / 6 },
    kept_previous: { done: 4, target: 7, share: 4 / 7 },
    kept_last_4_weeks: { done: 20, target: 28, share: 20 / 28 },
    trend: [],
  })),
  kept: { done: 10, target: 12, share: 10 / 12 },
  kept_previous: { done: 8, target: 14, share: 8 / 14 },
  kept_last_4_weeks: { done: 40, target: 56, share: 40 / 56 },
  days: [],
  trend: [],
}

beforeEach(() => {
  window.localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 14, 9, 0))
  api.getHabitsDay.mockResolvedValue(DAY)
  api.listFreezes.mockResolvedValue([])
  api.listHabits.mockResolvedValue([WAKE, READ, RUN])
  api.setHabitDay.mockResolvedValue({ day: '2026-11-14', result: 'done' })
  api.clearHabitDay.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('HabitsTodayBlock', () => {
  it('loads the Day tab’s view of the day, the freezes, and whether any habit exists', async () => {
    api.listHabits.mockResolvedValue([{ ...READ, archived_at: '2026-11-10T20:00:00' }])
    api.getHabitsSpan.mockResolvedValue(WEEK)
    expect(await loadHabitsToday('2026-11-14')).toEqual({
      view: DAY,
      week: WEEK,
      freezes: [],
      hasHabits: false,
    })
    expect(api.getHabitsSpan).toHaveBeenCalledWith('week', '2026-11-14')
    expect(api.getHabitsDay).toHaveBeenCalledWith('2026-11-14')
  })

  it('shows one count beside a heading that opens the Day tab, and the Day tab’s groups', () => {
    renderBlock(LOADED)
    const block = screen.getByRole('region', { name: 'Habits' })
    expect(within(block).getByRole('link', { name: 'Habits' })).toHaveAttribute(
      'href',
      '/habits?on=2026-11-14',
    )
    expect(within(block).getByText('2 of 3 done')).toBeVisible()
    // The count beside the heading is the card's only total: no ring, no "still to go".
    expect(within(block).queryByText('67%')).toBeNull()
    expect(within(block).queryByText('1 still to go.')).toBeNull()
    expect(
      within(block)
        .getAllByRole('region')
        .map((group) => group.getAttribute('aria-label')),
    ).toEqual(['Morning', 'Any time'])
    const morning = within(block).getByRole('region', { name: 'Morning' })
    expect(within(morning).getByText('Wake up early')).toBeVisible()
    // Compact rows keep the reason in the row's name, and the streak short ("12d") but read out.
    expect(
      within(morning).getByRole('button', { name: /Wake up early, .*06:48 · from sleep/ }),
    ).toBeVisible()
    expect(within(morning).getByText('12d')).toBeVisible()
    expect(within(morning).getByText('12 days')).toHaveClass('sr-only')
    const anyTime = within(block).getByRole('region', { name: 'Any time' })
    expect(within(anyTime).getByText('2 of 4 this week')).toBeVisible()
    expect(within(anyTime).getByText('3w')).toBeVisible()
  })

  it('ticks and unticks a habit you tick, then reloads Home', async () => {
    const onChanged = renderBlock(LOADED)
    fireEvent.click(screen.getByRole('button', { name: 'Done: Read 30 minutes' }))
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Done: Physical activity' }))
    await waitFor(() => expect(api.clearHabitDay).toHaveBeenCalledWith('run', '2026-11-14'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
  })

  it('shows a tick as Done at once, before the save answers', async () => {
    let answer: (value: unknown) => void = () => undefined
    api.setHabitDay.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    renderBlock(LOADED)
    const tick = screen.getByRole('button', { name: 'Done: Read 30 minutes' })
    expect(tick).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(tick)
    expect(tick).toHaveAttribute('aria-pressed', 'true')
    expect(tick).toBeEnabled()
    answer({ day: '2026-11-14', result: 'done' })
    await waitFor(() => expect(tick).toHaveAttribute('aria-pressed', 'false'))
  })

  it('opens the row menu from the name, with Open habit keeping the As of date', async () => {
    renderBlock(LOADED)
    const name = screen.getByRole('button', { name: 'Read 30 minutes, Not done yet' })
    fireEvent.pointerDown(name, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Mark done', 'Mark not done', 'Freeze this day', 'Open habit'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open habit' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/habit/read?on=2026-11-14')
  })

  it('shows the API’s message when a tick fails', async () => {
    api.setHabitDay.mockRejectedValue(new Error('offline'))
    renderBlock(LOADED)
    fireEvent.click(screen.getByRole('button', { name: 'Done: Read 30 minutes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save that. Try again.')
  })

  it('offers New habit when there are no habits, and says when none is scheduled', () => {
    renderBlock({ view: { ...DAY, done: 0, total: 0, rows: [] }, freezes: [], hasHabits: false })
    expect(screen.getByText('No habits yet')).toBeVisible()
    expect(screen.getByRole('button', { name: 'New habit' })).toBeVisible()
    expect(screen.queryByText('0 of 0 done')).not.toBeInTheDocument()
    cleanup()
    renderBlock({ view: { ...DAY, done: 0, total: 0, rows: [] }, freezes: [], hasHabits: true })
    expect(screen.getByText('No habits scheduled today.')).toBeVisible()
    cleanup()
    renderBlock({
      view: { ...DAY, day: '2026-11-12', done: 0, total: 0, rows: [] },
      freezes: [],
      hasHabits: true,
    })
    expect(screen.getByText('No habits scheduled on this day.')).toBeVisible()
  })

  it('says so when the habits could not load', () => {
    renderBlock(null)
    expect(screen.getByRole('status')).toHaveTextContent('Couldn’t load this right now.')
  })

  describe('tiles', () => {
    const tiles = () => within(screen.getByRole('list', { name: 'Habits on Home' }))

    it('ticks today from the ring and opens the detail from the name', async () => {
      api.getHabitDetail.mockReturnValue(new Promise(() => undefined))
      const onChanged = renderBlock({ ...LOADED, week: WEEK })
      expect(tiles().getAllByRole('listitem')).toHaveLength(2)
      fireEvent.click(
        tiles().getByRole('button', {
          name: 'Read 30 minutes, Sat 14 Nov: Not done yet, 5 of 7 this week',
        }),
      )
      await waitFor(() =>
        expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'),
      )
      await waitFor(() => expect(onChanged).toHaveBeenCalled())
      fireEvent.click(tiles().getByRole('button', { name: 'Physical activity' }))
      expect(await screen.findByRole('dialog', { name: 'Physical activity' })).toBeVisible()
      expect(api.getHabitDetail).toHaveBeenCalledWith('run', '2026-11-14', 91)
    })

    it('shows days past the target as a second ring and a plus, and a streak worth keeping', () => {
      const [read, run] = WEEK.rows
      const target = { ...run.target, period: 'week', done: 4, target: 4, extra: 2 }
      renderBlock({
        ...LOADED,
        week: {
          ...WEEK,
          rows: [
            { ...read, streak: { count: 1, period: 'day' } },
            { ...run, target } as typeof run,
          ],
        },
      })
      const [first, second] = tiles().getAllByRole('listitem')
      expect(second.querySelectorAll('.habit-extra')).toHaveLength(2)
      expect(second).toHaveTextContent('4 of 4+2')
      expect(
        within(second).getByRole('button', { name: /4 of 4 this week, 2 more than planned/ }),
      ).toBeInTheDocument()
      expect(within(second).getByText(/^Streak/)).toHaveClass('sr-only')
      expect(first.querySelectorAll('.habit-extra')).toHaveLength(0)
      expect(within(first).queryByText(/^Streak/)).toBeNull()
    })

    it('leads to the rest from the last tile when there are more than fit', () => {
      const rows = Array.from({ length: 9 }, (_, index) => ({
        ...WEEK.rows[0],
        habit: { ...READ, slug: `habit-${index}`, name: `Habit ${index}` },
      }))
      renderBlock({ ...LOADED, week: { ...WEEK, rows } })
      // Without a wide screen: three by two.
      expect(tiles().getAllByRole('listitem')).toHaveLength(6)
      expect(tiles().getByRole('link', { name: 'All habits, 4 more' })).toHaveAttribute(
        'href',
        '/habits?on=2026-11-14',
      )
    })

    it('lets you choose which show, remembers it, and keeps it', () => {
      renderBlock({ ...LOADED, week: WEEK })
      fireEvent.click(screen.getByRole('button', { name: /Choose/ }))
      const chooser = within(screen.getByRole('list', { name: 'Choose habits' }))
      fireEvent.click(chooser.getByRole('button', { name: 'Read 30 minutes' }))
      expect(screen.getByText('1 of 8 on Home')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Ready/ }))
      expect(tiles().getAllByRole('listitem')).toHaveLength(1)
      cleanup()
      renderBlock({ ...LOADED, week: WEEK })
      expect(tiles().getAllByRole('listitem')).toHaveLength(1)
    })
  })
})
