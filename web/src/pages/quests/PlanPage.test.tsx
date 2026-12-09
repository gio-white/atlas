// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Calendars, Plan, QuestTask, RescheduleItem, TimeBlock } from '@/lib/api'

const api = vi.hoisted(() => ({
  getPlan: vi.fn(),
  listQuestTasks: vi.fn(async () => []),
  createTimeBlock: vi.fn(),
  updateTimeBlock: vi.fn(),
  missTimeBlock: vi.fn(),
  deleteTimeBlock: vi.fn(),
  getCalendars: vi.fn(),
  getCalendarEvents: vi.fn(),
  setCalendarVisible: vi.fn(),
}))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))
vi.mock('@/lib/asOf', () => ({ useShell: () => ({ asOf: '2026-11-12' }) }))

import { PlanPage } from './PlanPage'

function task(overrides: Partial<QuestTask>): QuestTask {
  return {
    id: 7,
    title: 'Write the parser',
    description: null,
    status: 'todo',
    priority: 'normal',
    estimate_minutes: null,
    due_on: null,
    weight: null,
    weight_share: null,
    position: 0,
    parent: { kind: 'chapter', id: 3, title: 'Rust fundamentals' },
    path: [
      { kind: 'goal', id: 1, title: 'Become a capable engineer' },
      { kind: 'chapter', id: 3, title: 'Rust fundamentals' },
    ],
    inbox: false,
    standalone: false,
    organized_at: '2026-11-01T09:00:00Z',
    started_at: null,
    completed_at: null,
    archived_at: null,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    planned_minutes: 0,
    block_count: 0,
    ...overrides,
  }
}

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    start: '2026-11-09T00:00:00Z',
    end: '2026-11-16T00:00:00Z',
    blocks: [],
    not_scheduled: [],
    unscheduled: [],
    to_reschedule: [],
    ...overrides,
  }
}

function block(overrides: Partial<TimeBlock>): TimeBlock {
  return {
    id: 40,
    task_id: 7,
    start_at: '2026-11-10T09:00:00Z',
    end_at: '2026-11-10T10:00:00Z',
    status: 'scheduled',
    provider: 'internal',
    external_event_id: null,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    minutes: 60,
    unconfirmed: false,
    overlaps: false,
    ...overrides,
  }
}

const noCalendars: Calendars = {
  configured: false,
  account: null,
  redirect_uri: 'http://localhost:8000/calendars/google/callback',
  calendars: [],
}

function renderPage() {
  return render(
    <MemoryRouter>
      <PlanPage />
    </MemoryRouter>,
  )
}

/** A drag in jsdom: one shared DataTransfer from dragstart to drop. */
function dataTransfer() {
  const store = new Map<string, string>()
  return {
    setData: (type: string, value: string) => store.set(type, value),
    getData: (type: string) => store.get(type) ?? '',
    get types() {
      return [...store.keys()]
    },
    dropEffect: 'none',
    effectAllowed: 'all',
  }
}

/** jsdom's drag events carry no pointer position: set it by hand. */
function dragAt(
  element: HTMLElement,
  type: 'dragOver' | 'drop',
  transfer: ReturnType<typeof dataTransfer>,
  clientY: number,
) {
  const event = createEvent[type](element, { dataTransfer: transfer })
  Object.defineProperty(event, 'clientY', { value: clientY })
  Object.defineProperty(event, 'dataTransfer', { value: transfer })
  fireEvent(element, event)
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  api.getCalendars.mockResolvedValue(noCalendars)
  api.getCalendarEvents.mockResolvedValue({ start: '', end: '', events: [], errors: [] })
  api.createTimeBlock.mockImplementation(async (body) => block({ ...body, id: 99 }))
})
afterEach(cleanup)

describe('Plan: the tray above the calendar', () => {
  it('shows Next up, every unscheduled task, and past work as three layers', async () => {
    api.getPlan.mockResolvedValue(
      plan({
        not_scheduled: [task({})],
        unscheduled: [task({}), task({ id: 8, title: 'Book the flights', parent: null, path: [] })],
      }),
    )
    renderPage()

    const tray = await screen.findByRole('region', { name: 'Tasks to plan' })
    expect(within(tray).getByText('Write the parser')).toBeInTheDocument()
    expect(within(tray).queryByText('Book the flights')).not.toBeInTheDocument()

    fireEvent.click(within(tray).getByRole('button', { name: /Unscheduled/ }))
    expect(within(tray).getByText('Book the flights')).toBeInTheDocument()

    fireEvent.click(within(tray).getByRole('button', { name: /Needs a new time/ }))
    expect(
      within(tray).getByText('Nothing waiting: every past session is settled.'),
    ).toBeInTheDocument()
  })

  it('opens on Needs a new time when past work is waiting, and plans it for tomorrow', async () => {
    const waiting: RescheduleItem = {
      task: task({}),
      reason: 'unconfirmed',
      block: block({ id: 41, start_at: '2026-11-10T09:00:00Z', unconfirmed: true }),
    }
    api.getPlan.mockResolvedValue(plan({ to_reschedule: [waiting] }))
    renderPage()

    const tray = await screen.findByRole('region', { name: 'Tasks to plan' })
    expect(within(tray).getByText(/Not confirmed/)).toBeInTheDocument()
    fireEvent.click(
      within(tray).getByRole('button', { name: 'Plan Write the parser tomorrow at 9:00' }),
    )

    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
    expect(api.missTimeBlock).toHaveBeenCalledWith(41)
    const body = api.createTimeBlock.mock.calls[0][0]
    expect(body.task_id).toBe(7)
    expect(new Date(body.end_at).getTime() - new Date(body.start_at).getTime()).toBe(3600000)
  })

  it('plans a dragged task where it is dropped, snapped to 15 minutes', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({ estimate_minutes: 90 })] }))
    renderPage()

    const chip = await screen.findByTestId('tray-task-7')
    const transfer = dataTransfer()
    fireEvent.dragStart(chip, { dataTransfer: transfer })
    const day = screen.getByTestId('day-2026-11-11')
    day.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect
    // 10:20 at 48px an hour: snaps to 10:15.
    dragAt(day, 'dragOver', transfer, 10 * 48 + 16)
    expect(screen.getByTestId('drop-preview')).toHaveTextContent('10:15')
    dragAt(day, 'drop', transfer, 10 * 48 + 16)

    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
    const body = api.createTimeBlock.mock.calls[0][0]
    const start = new Date(body.start_at)
    expect([start.getHours(), start.getMinutes()]).toEqual([10, 15])
    expect(new Date(body.end_at).getTime() - start.getTime()).toBe(90 * 60000)
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('places a tapped task on the next tapped time', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({})] }))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Place Write the parser' }))
    expect(screen.getByText(/Tap a time to plan/)).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Plan a session on Thursday 12 November at 14:00' }),
    )

    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
    const start = new Date(api.createTimeBlock.mock.calls[0][0].start_at)
    expect([start.getDate(), start.getHours()]).toEqual([12, 14])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('moves a planned session by dragging it, keeping its length', async () => {
    const start = new Date(2026, 10, 10, 9, 0).toISOString()
    const end = new Date(2026, 10, 10, 10, 30).toISOString()
    api.getPlan.mockResolvedValue(
      plan({ blocks: [{ block: block({ start_at: start, end_at: end }), task: task({}) }] }),
    )
    api.updateTimeBlock.mockResolvedValue(block({}))
    renderPage()

    const session = await screen.findByTestId('cal-block-40')
    const transfer = dataTransfer()
    fireEvent.dragStart(session, { dataTransfer: transfer })
    const day = screen.getByTestId('day-2026-11-13')
    day.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect
    dragAt(day, 'drop', transfer, 16 * 48)

    await waitFor(() => expect(api.updateTimeBlock).toHaveBeenCalled())
    const [id, body] = api.updateTimeBlock.mock.calls[0]
    expect(id).toBe(40)
    const moved = new Date(body.start_at)
    expect([moved.getDate(), moved.getHours()]).toEqual([13, 16])
    expect(new Date(body.end_at).getTime() - moved.getTime()).toBe(90 * 60000)
  })
})

describe('Plan: calendars', () => {
  it('draws the shown Google calendars and hides one when its chip is turned off', async () => {
    api.getPlan.mockResolvedValue(plan())
    api.getCalendars.mockResolvedValue({
      ...noCalendars,
      configured: true,
      account: 'me@example.com',
      calendars: [
        { id: 1, name: 'Work', color: '#4285f4', primary: true, visible: true, position: 0 },
        { id: 2, name: 'Family', color: '#33b679', primary: false, visible: true, position: 1 },
      ],
    })
    api.getCalendarEvents.mockResolvedValue({
      start: '',
      end: '',
      errors: [],
      events: [
        {
          calendar_id: 1,
          uid: 'a',
          title: 'Standup',
          start_at: new Date(2026, 10, 11, 9, 30).toISOString(),
          end_at: new Date(2026, 10, 11, 10, 0).toISOString(),
          all_day: false,
          location: null,
        },
        {
          calendar_id: 2,
          uid: 'b',
          title: 'Grandma’s birthday',
          start_at: new Date(2026, 10, 12).toISOString(),
          end_at: new Date(2026, 10, 13).toISOString(),
          all_day: true,
          location: null,
        },
      ],
    })
    api.setCalendarVisible.mockResolvedValue({})
    renderPage()

    expect(await screen.findByText('Standup')).toBeInTheDocument()
    expect(within(screen.getByTestId('day-head-2026-11-12')).getByText('Grandma’s birthday'))
    fireEvent.click(screen.getByRole('button', { name: 'Work', pressed: true }))
    expect(screen.queryByText('Standup')).not.toBeInTheDocument()
    expect(api.setCalendarVisible).toHaveBeenCalledWith(1, false)
  })

  it('explains the one-time setup when Google sign-in is not configured', async () => {
    api.getPlan.mockResolvedValue(plan())
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add Google Calendar' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Google Calendar API/)).toBeInTheDocument()
    expect(
      within(dialog).getByText('http://localhost:8000/calendars/google/callback'),
    ).toBeInTheDocument()
  })
})
