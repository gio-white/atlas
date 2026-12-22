// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QuestTask, ScheduledBlock, TimeBlock, TodayQuests } from '@/lib/api'
import * as api from '@/lib/api'
import { localToUtc } from '@/lib/timeBlocks'

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  getPlan: vi.fn(),
}))

import { plannedMinutesByDay, sessionsOn, WeekCard } from './WeekCard'

// Thursday 12 Nov 2026; its week runs Monday 9 to Sunday 15.
const AS_OF = '2026-11-12'

function session(id: number, day: string, start: string, title: string): ScheduledBlock {
  return {
    block: {
      id,
      start_at: localToUtc(day, start),
      end_at: localToUtc(day, '23:00'),
      status: 'scheduled',
      unconfirmed: false,
    } as TimeBlock,
    task: { id, title, status: 'todo', path: [] } as unknown as QuestTask,
  }
}

const TODAY: TodayQuests = {
  date: AS_OF,
  blocks: [session(1, AS_OF, '21:00', 'Exercise')],
  unconfirmed: [],
  due_today: [],
  up_next: [],
}

const actions = {
  onSessionDone: vi.fn(),
  onCancel: vi.fn(),
  onMissed: vi.fn(),
  onOutcome: vi.fn(),
  onEdit: vi.fn(),
  busy: false,
}

function renderCard() {
  return render(
    <MemoryRouter>
      <WeekCard
        today={TODAY}
        week={null}
        asOf={AS_OF}
        search=""
        actions={actions}
        onPlan={() => {}}
      />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(api.getPlan).mockResolvedValue({
    start: '',
    end: '',
    not_scheduled: [],
    unscheduled: [],
    to_reschedule: [],
    unconfirmed: [],
    due: [],
    days: [],
    blocks: [
      ...TODAY.blocks,
      session(2, '2026-11-14', '10:00', 'Plan next week'),
      session(3, '2026-11-14', '08:00', 'Reading'),
    ],
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('sessionsOn', () => {
  it('keeps the sessions starting on a local day, in time order', () => {
    const blocks = [
      session(2, '2026-11-14', '10:00', 'B'),
      session(3, '2026-11-14', '08:00', 'A'),
      session(4, '2026-11-13', '08:00', 'C'),
    ]
    expect(sessionsOn(blocks, '2026-11-14').map((item) => item.task.title)).toEqual(['A', 'B'])
  })
})

describe('plannedMinutesByDay', () => {
  it('adds up each day’s session minutes, leaving out cancelled ones', () => {
    const cancelled = session(5, '2026-11-14', '20:00', 'D')
    cancelled.block.status = 'cancelled'
    const minutes = plannedMinutesByDay([
      session(2, '2026-11-14', '22:00', 'A'),
      session(3, '2026-11-14', '21:30', 'B'),
      session(4, '2026-11-13', '22:30', 'C'),
      cancelled,
    ])
    expect(minutes.get('2026-11-14')).toBe(150)
    expect(minutes.get('2026-11-13')).toBe(30)
  })
})

describe('WeekCard', () => {
  it('shows Monday to Sunday with the As of day chosen and today’s sessions', async () => {
    renderCard()
    const days = within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button')
    expect(days).toHaveLength(7)
    expect(days[3]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByTestId('session-1')).toHaveTextContent('Exercise')
    await waitFor(() => expect(days[5]).toHaveTextContent('has sessions'))
    expect(days[4]).not.toHaveTextContent('has sessions')
  })

  it('shows another day’s sessions from the week’s plan when you pick it', async () => {
    renderCard()
    const days = within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button')
    await waitFor(() => expect(days[5]).toHaveTextContent('has sessions'))
    fireEvent.click(days[5])
    const titles = screen.getAllByTestId(/^session-/).map((row) => row.textContent)
    expect(titles[0]).toContain('Reading')
    expect(titles[1]).toContain('Plan next week')
    fireEvent.click(screen.getByRole('button', { name: 'Session done: Reading' }))
    expect(actions.onSessionDone).toHaveBeenCalledWith(
      expect.objectContaining({ task: expect.objectContaining({ title: 'Reading' }) }),
    )
  })

  it('moves a week at a time and reads that week’s plan', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    expect(screen.getByRole('heading', { name: /16–22 Nov 2026/ })).toBeInTheDocument()
    expect(screen.getByText('No sessions on this day.')).toBeInTheDocument()
    await waitFor(() =>
      expect(api.getPlan).toHaveBeenLastCalledWith(
        localToUtc('2026-11-16', '00:00'),
        localToUtc('2026-11-23', '00:00'),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument()
    expect(screen.getByText('Today')).toBeInTheDocument()
  })
})
