// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Calendars, Plan, QuestTask, TimeBlock } from '@/lib/api'
import { onPhone } from '@/test/phone'

const api = vi.hoisted(() => ({
  getPlan: vi.fn(),
  listQuestTasks: vi.fn(async () => []),
  createTimeBlock: vi.fn(),
  updateTimeBlock: vi.fn(),
  missTimeBlock: vi.fn(),
  deleteTimeBlock: vi.fn(),
  completeTimeBlock: vi.fn(),
  reopenTimeBlock: vi.fn(),
  rescheduleTimeBlock: vi.fn(),
  listTimeBlocks: vi.fn(async () => []),
  getCalendars: vi.fn(),
  getCalendarEvents: vi.fn(),
  setCalendarVisible: vi.fn(),
  setSendingSessions: vi.fn(),
  connectGoogle: vi.fn(),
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
    unconfirmed: [],
    due: [],
    days: [],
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
  sessions: {
    enabled: false,
    allowed: false,
    pending: 0,
    sent_at: null,
    error: null,
    needs_sign_in: false,
  },
}

function renderPage() {
  return render(
    <MemoryRouter>
      <PlanPage />
    </MemoryRouter>,
  )
}

const PX = 52
const COLUMN = 100
const DAYS = ['09', '10', '11', '12', '13', '14', '15'].map((day) => `2026-11-${day}`)

/** jsdom lays nothing out: put the grid at the origin, seven columns of 100px. */
function layOut() {
  const box = (left: number, width: number, height: number) =>
    ({ left, right: left + width, top: 0, bottom: height, width, height }) as DOMRect
  screen.getByTestId('plan-grid').getBoundingClientRect = () => box(0, 700, 24 * PX)
  DAYS.forEach((date, index) => {
    screen.getByTestId(`day-${date}`).getBoundingClientRect = () =>
      box(index * COLUMN, COLUMN, 24 * PX)
  })
}

/** jsdom has no PointerEvent: a mouse event with the pointer's name carries what is read. */
function point(target: Element | Window, type: string, date: string, hour: number) {
  fireEvent(
    target,
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: DAYS.indexOf(date) * COLUMN + 50,
      clientY: hour * PX,
    }),
  )
}

/** Press on `element`, then move to a day and hour. */
function dragTo(element: Element, date: string, hour: number) {
  layOut()
  point(element, 'pointerdown', '2026-11-09', 0)
  point(window, 'pointermove', date, hour)
}
const drop = () => fireEvent(window, new MouseEvent('pointerup', { bubbles: true }))

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  api.getCalendars.mockResolvedValue(noCalendars)
  api.getCalendarEvents.mockResolvedValue({ start: '', end: '', events: [], errors: [] })
  api.createTimeBlock.mockImplementation(async (body) => block({ ...body, id: 99 }))
})
afterEach(cleanup)

describe('Plan: tasks beside the calendar', () => {
  it('lists next actions first, then the other tasks without a session', async () => {
    api.getPlan.mockResolvedValue(
      plan({
        not_scheduled: [task({})],
        unscheduled: [task({}), task({ id: 8, title: 'Book the flights', parent: null, path: [] })],
      }),
    )
    renderPage()

    const next = await screen.findByRole('list', { name: 'Next up' })
    expect(within(next).getByText('Write the parser')).toBeInTheDocument()
    const later = screen.getByRole('list', { name: 'Later' })
    expect(within(later).getByText('Book the flights')).toBeInTheDocument()
    expect(within(later).queryByText('Write the parser')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Past/ }))
    expect(screen.getByText('Nothing waiting: every past session is settled.')).toBeInTheDocument()
  })

  it('answers a past session, or gives its task a new time that undo takes back whole', async () => {
    const old = block({ id: 41, unconfirmed: true })
    api.getPlan.mockResolvedValue(
      plan({
        to_reschedule: [{ task: task({}), reason: 'unconfirmed', block: old }],
        unconfirmed: [{ task: task({}), block: old }],
      }),
    )
    api.rescheduleTimeBlock.mockImplementation(async (_id, body) => block({ ...body, id: 99 }))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /^Past/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Session done: Write the parser' }))
    await waitFor(() => expect(api.completeTimeBlock).toHaveBeenCalledWith(41))

    fireEvent.click(await screen.findByRole('button', { name: /^Plan Write the parser/ }))
    await waitFor(() => expect(api.rescheduleTimeBlock).toHaveBeenCalled())
    expect(api.rescheduleTimeBlock.mock.calls[0][0]).toBe(41)
    expect(api.createTimeBlock).not.toHaveBeenCalled()

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.reopenTimeBlock).toHaveBeenCalledWith(41))
    expect(api.deleteTimeBlock).toHaveBeenCalledWith(99)
  })

  it('plans a dragged task where it is dropped, snapped to 15 minutes', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({ estimate_minutes: 90 })] }))
    renderPage()

    dragTo(await screen.findByTestId('shelf-task-7'), '2026-11-11', 10.3)
    expect(screen.getByTestId('drop-preview')).toHaveTextContent('10:15–11:45')
    drop()

    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
    const body = api.createTimeBlock.mock.calls[0][0]
    const start = new Date(body.start_at)
    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([11, 10, 15])
    expect(new Date(body.end_at).getTime() - start.getTime()).toBe(90 * 60000)
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('calls a drag off with Escape', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({})] }))
    renderPage()
    dragTo(await screen.findByTestId('shelf-task-7'), '2026-11-11', 10)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('drop-preview')).not.toBeInTheDocument()
    drop()
    expect(api.createTimeBlock).not.toHaveBeenCalled()
  })

  it('places a tapped task on the next tapped time', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({})] }))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Place Write the parser' }))
    expect(screen.getByText(/Tap a time for/)).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Plan a session on Thursday 12 November at 14:00' }),
    )

    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
    const start = new Date(api.createTimeBlock.mock.calls[0][0].start_at)
    expect([start.getDate(), start.getHours()]).toEqual([12, 14])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Plan: sessions on the grid', () => {
  const start = new Date(2026, 10, 10, 9, 0).toISOString()
  const end = new Date(2026, 10, 10, 10, 30).toISOString()

  it('moves a planned session, keeping its length, and says what it lands on', async () => {
    const other = block({
      id: 50,
      start_at: new Date(2026, 10, 13, 16, 0).toISOString(),
      end_at: new Date(2026, 10, 13, 17, 0).toISOString(),
    })
    api.getPlan.mockResolvedValue(
      plan({
        blocks: [
          { block: block({ start_at: start, end_at: end }), task: task({}) },
          { block: other, task: task({ id: 8, title: 'Read a chapter' }) },
        ],
      }),
    )
    api.updateTimeBlock.mockResolvedValue(block({}))
    renderPage()

    dragTo(await screen.findByTestId('cal-block-40'), '2026-11-13', 16)
    expect(screen.getByTestId('drop-preview')).toHaveTextContent('Overlaps Read a chapter')
    drop()

    await waitFor(() => expect(api.updateTimeBlock).toHaveBeenCalled())
    const [id, body] = api.updateTimeBlock.mock.calls[0]
    expect(id).toBe(40)
    const moved = new Date(body.start_at)
    expect([moved.getDate(), moved.getHours()]).toEqual([13, 16])
    expect(new Date(body.end_at).getTime() - moved.getTime()).toBe(90 * 60000)
  })

  it('changes the length by the lower edge, and moves with Alt and the arrows', async () => {
    api.getPlan.mockResolvedValue(
      plan({ blocks: [{ block: block({ start_at: start, end_at: end }), task: task({}) }] }),
    )
    api.updateTimeBlock.mockResolvedValue(block({}))
    renderPage()

    dragTo(await screen.findByTestId('resize-40'), '2026-11-10', 12)
    drop()
    await waitFor(() => expect(api.updateTimeBlock).toHaveBeenCalledTimes(1))
    expect(api.updateTimeBlock.mock.calls[0][1]).toEqual({
      start_at: start,
      end_at: new Date(2026, 10, 10, 12, 0).toISOString(),
    })

    fireEvent.keyDown(screen.getByRole('button', { name: /^Write the parser, 09:00/ }), {
      key: 'ArrowRight',
      altKey: true,
    })
    await waitFor(() => expect(api.updateTimeBlock).toHaveBeenCalledTimes(2))
    expect(new Date(api.updateTimeBlock.mock.calls[1][1].start_at).getDate()).toBe(11)
  })

  it('shows the tasks due on a day', async () => {
    api.getPlan.mockResolvedValue(plan({ due: [task({ due_on: '2026-11-12' })] }))
    renderPage()
    const head = await screen.findByTestId('day-head-2026-11-12')
    expect(within(head).getByRole('button', { name: 'Due: Write the parser' })).toBeInTheDocument()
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

    fireEvent.click(await screen.findByRole('button', { name: 'Calendars' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Google Calendar API/)).toBeInTheDocument()
    expect(
      within(dialog).getByText('http://localhost:8000/calendars/google/callback'),
    ).toBeInTheDocument()
  })

  it('turns sending sessions to Google off and says how it is going', async () => {
    const connected = { ...noCalendars, configured: true, account: 'me@example.com' }
    const on = { ...noCalendars.sessions, enabled: true, allowed: true, pending: 2 }
    api.getPlan.mockResolvedValue(plan())
    api.getCalendars.mockResolvedValue({ ...connected, sessions: on })
    api.setSendingSessions.mockResolvedValue({
      ...connected,
      sessions: { ...on, enabled: false, pending: 0 },
    })
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Calendars' }))
    expect(await screen.findByText('Sending 2 changes…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Send my sessions to Google' }))
    expect(await screen.findByText('Off. Past sessions stay in Google.')).toBeInTheDocument()
    expect(api.setSendingSessions).toHaveBeenCalledWith(false)
  })

  it('asks Google for permission before sending for the first time', async () => {
    api.getPlan.mockResolvedValue(plan())
    api.getCalendars.mockResolvedValue({
      ...noCalendars,
      configured: true,
      account: 'me@example.com',
    })
    api.connectGoogle.mockRejectedValue(new Error('stay here'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Calendars' }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Send my sessions to Google' }))
    await waitFor(() => expect(api.connectGoogle).toHaveBeenCalledWith(expect.any(String), true))
    expect(api.setSendingSessions).not.toHaveBeenCalled()
  })

  it('says on the page when sending has stopped, until dismissed', async () => {
    const connected = { ...noCalendars, configured: true, account: 'me@example.com' }
    api.getPlan.mockResolvedValue(plan())
    api.getCalendars.mockResolvedValue({
      ...connected,
      sessions: { ...noCalendars.sessions, allowed: true, error: 'The Atlas calendar was deleted' },
    })
    api.setSendingSessions.mockResolvedValue(connected)
    renderPage()

    expect(await screen.findByText('The Atlas calendar was deleted')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() =>
      expect(screen.queryByText('The Atlas calendar was deleted')).not.toBeInTheDocument(),
    )
  })
})

describe('Plan on a phone', () => {
  beforeEach(onPhone)
  afterEach(() => vi.unstubAllGlobals())

  it('shows the day, and places a task from the bar under it', async () => {
    api.getPlan.mockResolvedValue(plan({ not_scheduled: [task({})] }))
    renderPage()
    expect(await screen.findByTestId('day-2026-11-12')).toBeInTheDocument()
    expect(screen.queryByTestId('day-2026-11-11')).not.toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: '1 task to plan' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Write the parser/ }))
    expect(await screen.findByText(/^Press a time for/)).toHaveTextContent('Write the parser')
    fireEvent.click(screen.getByRole('button', { name: /10:00/ }))
    await waitFor(() => expect(api.createTimeBlock).toHaveBeenCalled())
  })

  it('asks about a session that is over before its task needs a new time', async () => {
    const old = block({ id: 41, unconfirmed: true })
    api.getPlan.mockResolvedValue(
      plan({
        to_reschedule: [{ task: task({}), reason: 'unconfirmed', block: old }],
        unconfirmed: [{ task: task({}), block: old }],
      }),
    )
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /1 to answer/ }))
    expect(screen.queryByRole('list', { name: 'Needs a new time' })).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Didn’t happen: Write the parser' }))
    await waitFor(() => expect(api.missTimeBlock).toHaveBeenCalledWith(41))
  })
})
