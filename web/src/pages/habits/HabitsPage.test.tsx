// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HabitSpanRow, HabitsSpanView } from '@/lib/api'

import { dayResult, habit, MANUAL, READ, WAKE, WEEK_DAYS } from './testFixtures'

const api = vi.hoisted(() => ({
  getHabitsSpan: vi.fn(),
  listFreezes: vi.fn(),
  listHabits: vi.fn(),
  setHabitDay: vi.fn(),
  clearHabitDay: vi.fn(),
  createFreeze: vi.fn(),
  setHabitFlag: vi.fn(),
  archiveHabit: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))
vi.mock('@/lib/asOf', () => ({ useAsOf: () => '2026-11-14' }))
vi.mock('@/lib/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/utils')>()),
  todayIso: () => '2026-11-14',
}))

import { HabitsPage } from './HabitsPage'

const RUN = habit('run', 'Physical activity', {
  rule: { ...MANUAL, frequency: 'times_a_week', times: 4 },
})
const OLD = habit('old', 'Read before bed', { archived_at: '2026-11-09T20:00:00' })

function row(
  h: typeof READ,
  statuses: HabitSpanRow['days'][number]['status'][],
  target: HabitSpanRow['target'],
): HabitSpanRow {
  return {
    habit: h,
    days: WEEK_DAYS.map((day, i) => dayResult(day, statuses[i])),
    streak: { count: 4, period: target?.period === 'week' ? 'week' : 'day' },
    progress: null,
    target,
    best_streak: 6,
    kept: { done: 4, target: 5, share: 0.8 },
    kept_previous: { done: 3, target: 5, share: 0.6 },
    kept_last_4_weeks: { done: 20, target: 28, share: 20 / 28 },
    trend: WEEK_DAYS.slice(0, 1).map((day) => ({
      start: day,
      end: WEEK_DAYS[6],
      done: 4,
      target: 5,
      share: 0.8,
    })),
  }
}

const WEEK: HabitsSpanView = {
  span: 'week',
  as_of: '2026-11-14',
  start: '2026-11-09',
  end: '2026-11-15',
  rows: [
    row(WAKE, ['done', 'done', 'not_done', 'done', 'done', 'waiting', 'upcoming'], {
      period: 'day',
      done: 4,
      target: 7,
      expected: 5,
      left: 2,
      pace: 'behind',
    }),
    row(READ, ['done', 'done', 'done', 'done', 'done', 'open', 'upcoming'], {
      period: 'day',
      done: 5,
      target: 7,
      expected: 5,
      left: 2,
      pace: 'on_track',
    }),
    row(RUN, ['done', 'blank', 'done', 'done', 'done', 'open', 'upcoming'], {
      period: 'week',
      done: 4,
      target: 4,
      expected: 2,
      left: 0,
      pace: 'kept',
    }),
  ],
  kept: { done: 13, target: 15, share: 13 / 15 },
  kept_previous: { done: 9, target: 15, share: 0.6 },
  kept_last_4_weeks: { done: 60, target: 84, share: 60 / 84 },
  days: WEEK_DAYS.map((day, i) => ({ day, done: i < 5 ? 2 : 0, total: i < 5 ? 3 : 0 })),
  trend: [{ start: '2026-11-09', end: '2026-11-15', done: 13, target: 15, share: 13 / 15 }],
}

function Where() {
  const location = useLocation()
  return <output data-testid="where">{location.search}</output>
}

function renderPage(entry = '/habits') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/habits"
          element={
            <>
              <HabitsPage />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('HabitsPage', () => {
  beforeEach(() => {
    api.getHabitsSpan.mockResolvedValue(WEEK)
    api.listFreezes.mockResolvedValue([])
    api.listHabits.mockResolvedValue([WAKE, READ, RUN, OLD])
    api.setHabitDay.mockResolvedValue({ day: '2026-11-14', result: 'done' })
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('lists the tracked habits, the week as bars with each target, and stats for all', async () => {
    renderPage()
    const list = await screen.findByRole('complementary', { name: 'Your habits' })
    expect(within(list).getByRole('button', { name: /Wake up early/ })).toBeVisible()
    expect(within(list).getByRole('link', { name: 'Read before bed' })).toBeVisible()
    const calendar = screen.getByRole('list', { name: 'Habits this week' })
    expect(within(calendar).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getAllByText('4 of 7 this week, behind, 2 days left')[0]).toBeInTheDocument()
    expect(screen.getAllByText('4 of 4 this week, kept')[0]).toBeInTheDocument()
    expect(screen.getByLabelText('Wake up early, Wed 11 Nov: Not done')).toBeInTheDocument()
    expect(screen.getByText('This week · All habits')).toBeVisible()
    expect(screen.getByText('Kept this week').parentElement).toHaveTextContent('87%')
    expect(screen.getByText('+27 pts vs last week')).toBeVisible()
  })

  it('narrows the calendar and stats to a picked habit, and shows all again on a second pick', async () => {
    renderPage()
    const list = await screen.findByRole('complementary', { name: 'Your habits' })
    fireEvent.click(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('habit=read'))
    const calendar = screen.getByRole('list', { name: 'Habits this week' })
    expect(within(calendar).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('This week · Read 30 minutes')).toBeVisible()
    expect(screen.getByText('Best 6 days')).toBeVisible()
    fireEvent.click(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    await waitFor(() => expect(screen.getByTestId('where')).toBeEmptyDOMElement())
    expect(
      within(screen.getByRole('list', { name: 'Habits this week' })).getAllByRole('listitem'),
    ).toHaveLength(3)
  })

  it('flags a habit from its right-click menu, lists it first, and clears the flag', async () => {
    api.setHabitFlag.mockResolvedValue(READ)
    renderPage()
    const list = await screen.findByRole('complementary', { name: 'Your habits' })
    fireEvent.contextMenu(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    const menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Priority/ }))
    await waitFor(() => expect(api.setHabitFlag).toHaveBeenCalledWith('read', 'priority'))
    await waitFor(() =>
      expect(within(list).getAllByRole('button')[0]).toHaveTextContent(
        'Read 30 minutes, flagged Priority',
      ),
    )
    const calendar = screen.getByRole('list', { name: 'Habits this week' })
    expect(within(calendar).getAllByRole('listitem')[0]).toHaveAccessibleName('Read 30 minutes')

    fireEvent.contextMenu(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    const again = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    expect(within(again).getByRole('menuitemradio', { name: /Priority/ })).toBeChecked()
    fireEvent.click(within(again).getByRole('menuitemradio', { name: 'No flag' }))
    await waitFor(() => expect(api.setHabitFlag).toHaveBeenLastCalledWith('read', null))
  })

  it('answers the day and archives from the menu', async () => {
    api.archiveHabit.mockResolvedValue(READ)
    renderPage()
    const list = await screen.findByRole('complementary', { name: 'Your habits' })
    fireEvent.contextMenu(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    let menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    expect(within(menu).getByText('Today')).toBeVisible()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark done' }))
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'))

    fireEvent.contextMenu(within(list).getByRole('button', { name: /Read 30 minutes/ }))
    menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Archive' }))
    await waitFor(() => expect(api.archiveHabit).toHaveBeenCalledWith('read'))
  })

  it("reaches a ticked day's other answers with a right-click on its bar", async () => {
    renderPage()
    fireEvent.contextMenu(await screen.findByLabelText('Read 30 minutes, Sat 14 Nov: Not done yet'))
    const menu = await screen.findByRole('menu')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Freeze this day' }))
    await waitFor(() =>
      expect(api.createFreeze).toHaveBeenCalledWith({
        habit: 'read',
        start_on: '2026-11-14',
        end_on: '2026-11-14',
      }),
    )
  })

  it('ticks a habit you tick from its bar', async () => {
    renderPage()
    fireEvent.click(await screen.findByLabelText('Read 30 minutes, Sat 14 Nov: Not done yet'))
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'))
  })

  it('switches to the month, reloading its view and keeping the choice in the address', async () => {
    renderPage()
    await screen.findByRole('complementary', { name: 'Your habits' })
    expect(api.getHabitsSpan).toHaveBeenLastCalledWith('week', '2026-11-14')
    const monthDays = Array.from(
      { length: 30 },
      (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`,
    )
    api.getHabitsSpan.mockResolvedValue({
      ...WEEK,
      span: 'month',
      start: '2026-11-01',
      end: '2026-11-30',
      rows: WEEK.rows.map((item) => ({
        ...item,
        days: monthDays.map((day) => dayResult(day, day < '2026-11-14' ? 'done' : 'upcoming')),
      })),
      days: monthDays.map((day) => ({ day, done: 1, total: 3 })),
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('view=month'))
    await waitFor(() => expect(api.getHabitsSpan).toHaveBeenLastCalledWith('month', '2026-11-14'))
    expect(await screen.findByText('Monthly calendar')).toBeVisible()
    expect(screen.getByText('November 2026')).toBeVisible()
    expect(screen.getByText('Kept this month')).toBeVisible()
    expect(screen.getByTitle('Read 30 minutes, Mon 30 Nov: Upcoming')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Month' })).toBeChecked()
  })

  it('says when there are no habits yet', async () => {
    api.getHabitsSpan.mockResolvedValue({ ...WEEK, rows: [] })
    renderPage()
    expect(await screen.findByText('No habits yet')).toBeVisible()
  })
})
