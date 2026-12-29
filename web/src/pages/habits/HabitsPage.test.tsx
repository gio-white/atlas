// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HabitDetail, HabitSpanRow, HabitsSpanView } from '@/lib/api'

import { HABITS_CHANGED_EVENT } from '@/lib/habits'
import { onPhone } from '@/test/phone'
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
  getHabitDetail: vi.fn(),
  setHabitNote: vi.fn(),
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
      extra: 0,
    }),
    row(READ, ['done', 'done', 'done', 'done', 'done', 'open', 'upcoming'], {
      period: 'day',
      done: 5,
      target: 7,
      expected: 5,
      left: 2,
      pace: 'on_track',
      extra: 0,
    }),
    row(RUN, ['done', 'blank', 'done', 'done', 'done', 'open', 'upcoming'], {
      period: 'week',
      done: 4,
      target: 4,
      expected: 2,
      left: 0,
      pace: 'kept',
      extra: 0,
    }),
  ],
  kept: { done: 13, target: 15, share: 13 / 15 },
  kept_previous: { done: 9, target: 15, share: 0.6 },
  kept_last_4_weeks: { done: 60, target: 84, share: 60 / 84 },
  days: WEEK_DAYS.map((day, i) => ({ day, done: i < 5 ? 2 : 0, total: i < 5 ? 3 : 0 })),
  trend: [{ start: '2026-11-09', end: '2026-11-15', done: 13, target: 15, share: 13 / 15 }],
}

const DETAIL: HabitDetail = {
  habit: READ,
  as_of: '2026-11-14',
  current_streak: { count: 4, period: 'day' },
  best_streak: 6,
  kept_last_4_weeks: { done: 20, target: 28, share: 20 / 28 },
  history: [],
  recent: WEEK_DAYS.slice(0, 6)
    .reverse()
    .map((day) => dayResult(day, day === '2026-11-14' ? 'open' : 'done')),
  freezes: [],
  notes: [{ day: '2026-11-14', text: 'Short session', updated_at: '2026-11-14T08:00:00Z' }],
}

/** The habit names on the matrix rows (the buttons that open each habit's detail). */
const NAMES = /^(Wake up early|Read 30 minutes|Physical activity)$/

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

  it('shows the week as a matrix of rows with each target, archived habits, and stats for all', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'Wake up early' })).toBeVisible()
    expect(screen.getAllByRole('button', { name: NAMES })).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Read before bed' })).toBeVisible()
    expect(screen.getAllByText('4 of 7 this week, behind, 2 days left')[0]).toBeInTheDocument()
    expect(screen.getAllByText('4 of 4 this week, kept')[0]).toBeInTheDocument()
    expect(screen.getByLabelText('Wake up early, Wed 11 Nov: Not done')).toBeInTheDocument()
    expect(screen.getByText('This week · All habits')).toBeVisible()
    expect(screen.getByText('Kept this week').parentElement).toHaveTextContent('87%')
    expect(screen.getByText('+27 pts vs last week')).toBeVisible()
  })

  it('ignores an older answer that arrives after a newer one', async () => {
    let answerFirst = (_: typeof WEEK) => {}
    api.getHabitsSpan.mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve
      }),
    )
    renderPage()
    await act(async () => void window.dispatchEvent(new Event(HABITS_CHANGED_EVENT)))
    expect(await screen.findAllByRole('button', { name: NAMES })).toHaveLength(3)
    await act(async () => answerFirst({ ...WEEK, rows: WEEK.rows.slice(0, 1) }))
    expect(screen.getAllByRole('button', { name: NAMES })).toHaveLength(3)
  })

  it("opens a habit's detail from its row, narrows the stats, and closes it again", async () => {
    api.getHabitDetail.mockResolvedValue(DETAIL)
    api.setHabitNote.mockResolvedValue({ day: '2026-11-14', text: 'Felt good', updated_at: '' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Read 30 minutes' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('habit=read'))
    expect(screen.getByText('This week · Read 30 minutes')).toBeVisible()
    const sheet = await screen.findByRole('dialog', { name: 'Read 30 minutes' })
    await waitFor(() => expect(api.getHabitDetail).toHaveBeenCalledWith('read', '2026-11-14', 91))
    const note = await within(sheet).findByRole('textbox')
    await waitFor(() => expect(note).toHaveValue('Short session'))
    fireEvent.change(note, { target: { value: 'Felt good' } })
    fireEvent.blur(note)
    await waitFor(() =>
      expect(api.setHabitNote).toHaveBeenCalledWith('read', '2026-11-14', 'Felt good'),
    )
    expect(within(sheet).getByRole('link', { name: /Start 25m focus/ })).toHaveAttribute(
      'href',
      '/focus?mode=timer&for=Read+30+minutes&minutes=25',
    )
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getByTestId('where')).toBeEmptyDOMElement())
  })

  it('flags a habit from its right-click menu, lists it first, and clears the flag', async () => {
    api.setHabitFlag.mockResolvedValue(READ)
    renderPage()
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'Read 30 minutes' }))
    const menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Priority/ }))
    await waitFor(() => expect(api.setHabitFlag).toHaveBeenCalledWith('read', 'priority'))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: NAMES })[0]).toHaveTextContent(
        'Read 30 minutes',
      ),
    )

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Read 30 minutes' }))
    const again = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    expect(within(again).getByRole('menuitemradio', { name: /Priority/ })).toBeChecked()
    fireEvent.click(within(again).getByRole('menuitemradio', { name: 'No flag' }))
    await waitFor(() => expect(api.setHabitFlag).toHaveBeenLastCalledWith('read', null))
  })

  it('answers the day and archives from the menu', async () => {
    api.archiveHabit.mockResolvedValue(READ)
    renderPage()
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'Read 30 minutes' }))
    let menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    expect(within(menu).getByText('Today')).toBeVisible()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark done' }))
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'))

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Read 30 minutes' }))
    menu = await screen.findByRole('menu', { name: 'Read 30 minutes menu' })
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Archive' }))
    await waitFor(() => expect(api.archiveHabit).toHaveBeenCalledWith('read'))
  })

  it("reaches a ticked day's other answers with a right-click on its pill", async () => {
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

  it('ticks a day with a click and with a press on its pill', async () => {
    renderPage()
    fireEvent.click(await screen.findByLabelText('Read 30 minutes, Sat 14 Nov: Not done yet'))
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', 'done'))

    const run = screen.getByLabelText(/^Physical activity, Tue 10 Nov/)
    fireEvent.pointerDown(run, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(window)
    await waitFor(() => expect(api.setHabitDay).toHaveBeenCalledWith('run', '2026-11-10', 'done'))
  })

  it('moves between days and rows with the arrow keys', async () => {
    renderPage()
    const name = await screen.findByRole('button', { name: 'Wake up early' })
    name.focus()
    fireEvent.keyDown(name, { key: 'ArrowRight' })
    expect(document.activeElement).toHaveAccessibleName(/^Wake up early, Mon 9 Nov/)
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
    expect(document.activeElement).toHaveAccessibleName(/^Read 30 minutes, Mon 9 Nov/)
  })

  it('switches to the month, reloading its view and keeping the choice in the address', async () => {
    // A phone's row: days 20px wide in a track that shows 300px of them.
    const size = (name: 'offsetLeft' | 'offsetWidth', read: (this: HTMLElement) => number) =>
      vi.spyOn(HTMLElement.prototype, name, 'get').mockImplementation(read)
    const sizes = [
      size('offsetLeft', function (this: HTMLElement) {
        return Array.from(this.parentElement?.children ?? []).indexOf(this) * 20
      }),
      size('offsetWidth', () => 20),
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300),
    ]
    renderPage()
    await screen.findByRole('button', { name: 'Wake up early' })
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
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('view=month'))
    await waitFor(() => expect(api.getHabitsSpan).toHaveBeenLastCalledWith('month', '2026-11-14'))
    expect(await screen.findByText('Monthly calendar')).toBeVisible()
    expect(screen.getByText('November 2026')).toBeVisible()
    expect(screen.getByText('Kept this month')).toBeVisible()
    expect(screen.getByTitle('Read 30 minutes, Mon 30 Nov: Upcoming')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Month' })).toHaveAttribute('aria-selected', 'true')
    // The 14th is in the middle of the row: 13 days before it, less half of what is left over.
    const track = screen.getByTitle('Read 30 minutes, Mon 30 Nov: Upcoming').closest('.hm-track')
    expect(track?.scrollLeft).toBe(13 * 20 - (300 - 20) / 2)
    for (const spy of sizes) spy.mockRestore()
  })

  it('says when there are no habits yet', async () => {
    api.getHabitsSpan.mockResolvedValue({ ...WEEK, rows: [] })
    renderPage()
    expect(await screen.findByText('No habits yet')).toBeVisible()
  })
})

describe('HabitsPage on a phone', () => {
  beforeEach(() => {
    onPhone()
    api.getHabitsSpan.mockResolvedValue(WEEK)
    api.listFreezes.mockResolvedValue([])
    api.listHabits.mockResolvedValue([WAKE, READ, RUN, OLD])
    api.setHabitDay.mockResolvedValue({ day: '2026-11-14', result: 'done' })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("opens on today's habits, each with a tick for today", async () => {
    renderPage()
    const list = await screen.findByRole('list', { name: 'Habits' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(within(list).getByRole('button', { name: /^Read 30 minutes.*5 of 7/ })).toBeVisible()
    // Wake up early comes from your data: nothing to tick.
    expect(within(list).getByRole('button', { name: /^Wake up early: / })).not.toHaveAttribute(
      'aria-pressed',
    )
    const tick = within(list).getByRole('button', { name: /^Read 30 minutes: / })
    expect(tick).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(tick)
    expect(tick).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() =>
      expect(api.setHabitDay).toHaveBeenCalledWith('read', '2026-11-14', expect.anything()),
    )
  })

  it("opens a habit's month large, to tick any of its days", async () => {
    api.getHabitsSpan.mockResolvedValue({ ...WEEK, span: 'month' })
    renderPage('/habits?view=month')
    fireEvent.click(await screen.findByRole('button', { name: /^Physical activity/ }))
    const sheet = await screen.findByRole('dialog', { name: 'Physical activity' })
    expect(within(sheet).getByRole('button', { name: /15 November/ })).toBeDisabled()
    fireEvent.click(within(sheet).getByRole('button', { name: /10 November/ }))
    await waitFor(() =>
      expect(api.setHabitDay).toHaveBeenCalledWith('run', '2026-11-10', expect.anything()),
    )
    fireEvent.click(within(sheet).getByRole('button', { name: 'Streak, notes and target' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('habit=run'))
  })
})
