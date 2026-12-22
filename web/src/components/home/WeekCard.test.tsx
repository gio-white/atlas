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

import { blockState, sessionsOn, WeekCard } from './WeekCard'

// Thursday 12 Nov 2026; its week runs Monday 9 to Sunday 15.
const AS_OF = '2026-11-12'

function session(
  id: number,
  day: string,
  start: string,
  title: string,
  rest: Partial<TimeBlock> = {},
): ScheduledBlock {
  return {
    block: {
      id,
      start_at: localToUtc(day, start),
      end_at: localToUtc(day, '23:00'),
      status: 'scheduled',
      unconfirmed: false,
      ...rest,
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

function renderCard(today = TODAY) {
  return render(
    <MemoryRouter>
      <WeekCard
        today={today}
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

describe('blockState', () => {
  it('tells a session that needs an answer from a planned, done or missed one', () => {
    const state = (rest: Partial<TimeBlock>) => blockState(session(1, AS_OF, '10:00', 'A', rest))
    expect(state({})).toBe('planned')
    expect(state({ unconfirmed: true })).toBe('ask')
    expect(state({ status: 'completed' })).toBe('done')
    expect(state({ status: 'missed' })).toBe('missed')
  })
})

describe('WeekCard', () => {
  const answer = () => within(screen.getByRole('region', { name: 'Session' }))

  it('shows Monday to Sunday with a block per session and the As of day marked', async () => {
    renderCard()
    const days = within(screen.getByRole('list', { name: 'Days' })).getAllByRole('listitem')
    expect(days).toHaveLength(7)
    expect(days[3]).toHaveAttribute('aria-current', 'date')
    expect(within(days[3]).getByTestId('session-1')).toHaveTextContent('Exercise')
    await within(days[5]).findByTestId('session-2')
    expect(
      within(days[5])
        .getAllByRole('button')
        .map((block) => block.textContent),
    ).toEqual(['08:00Reading', '10:00Plan next week'])
    expect(answer().getByText('Nothing waiting for an answer.')).toBeInTheDocument()
  })

  it('puts the block you press in the row below, and lets it go on a second press', async () => {
    renderCard()
    const block = await screen.findByTestId('session-3')
    fireEvent.click(block)
    expect(block).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(answer().getByRole('button', { name: 'Session done: Reading' }))
    expect(actions.onSessionDone).toHaveBeenCalledWith(
      expect.objectContaining({ task: expect.objectContaining({ title: 'Reading' }) }),
    )
    fireEvent.click(block)
    expect(answer().getByText('Nothing waiting for an answer.')).toBeInTheDocument()
  })

  it('asks about the oldest session without an answer, also from an earlier week', () => {
    const older = session(7, '2026-11-05', '18:00', 'Call the bank', { unconfirmed: true })
    const newer = session(8, '2026-11-11', '18:00', 'Run', { unconfirmed: true })
    renderCard({ ...TODAY, unconfirmed: [newer, older] })
    expect(answer().getByText('Call the bank')).toBeInTheDocument()
    expect(answer().getByText(/Did it happen\? 1 more after this\./)).toBeInTheDocument()
    fireEvent.click(answer().getByRole('button', { name: /^Yes, it happened/ }))
    expect(actions.onSessionDone).toHaveBeenCalledWith(older)
    fireEvent.click(answer().getByRole('button', { name: /^No, it didn’t happen/ }))
    expect(actions.onMissed).toHaveBeenCalledWith(older)
    fireEvent.click(answer().getByRole('button', { name: /^Plan again/ }))
    expect(actions.onEdit).toHaveBeenCalledWith(older)
  })

  it('moves a week at a time and reads that week’s plan', async () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    expect(screen.getByRole('heading', { name: /16–22 Nov 2026/ })).toBeInTheDocument()
    expect(screen.queryByTestId('session-1')).toBeNull()
    await waitFor(() =>
      expect(api.getPlan).toHaveBeenLastCalledWith(
        localToUtc('2026-11-16', '00:00'),
        localToUtc('2026-11-23', '00:00'),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument()
    expect(screen.getByTestId('session-1')).toBeInTheDocument()
  })
})
