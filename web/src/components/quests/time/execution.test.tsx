// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QuestTask, ScheduledBlock, TimeBlock, TodayQuests } from '@/lib/api'
import * as api from '@/lib/api'
import { addDays, localToUtc, OUTCOME_LEARNED_KEY, utcToLocal, weekDays } from '@/lib/timeBlocks'
import { HomePage } from '@/pages/HomePage'
import { HOUR_PX, PlanGrid } from './PlanGrid'
import { TaskTimeBlocks } from './TaskTimeBlocks'
import { TimeBlockDialog } from './TimeBlockDialog'

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    // Home's one request fails, so each source is asked for on its own.
    getHome: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getTodayQuests: vi.fn(),
    completeTimeBlock: vi.fn(async () => ({})),
    cancelTimeBlock: vi.fn(async () => ({})),
    missTimeBlock: vi.fn(async () => ({})),
    // Home's other blocks load on their own; here they fail quietly and show as unavailable.
    listHabits: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getHabitsDay: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    listFreezes: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getJournal: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getWeekSoFar: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getMainQuests: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getSleepView: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getScreenDashboard: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    getPlan: vi.fn(async () => Promise.reject(new Error('not in this test'))),
    createTimeBlock: vi.fn(async () => ({})),
    updateTimeBlock: vi.fn(async () => ({})),
    deleteTimeBlock: vi.fn(async () => undefined),
    updateQuestTask: vi.fn(async () => ({})),
    getQuestTask: vi.fn(),
    listQuestTasks: vi.fn(async () => []),
  }
})

const TODAY = '2026-11-09'

function task(overrides: Partial<QuestTask> = {}): QuestTask {
  return {
    id: 7,
    title: 'Write a CLI that parses CSV files',
    description: null,
    status: 'todo',
    priority: 'normal',
    estimate_minutes: 180,
    due_on: null,
    weight: null,
    weight_share: null,
    position: 0,
    parent: { kind: 'chapter', id: 3, title: 'Rust fundamentals' },
    path: [
      { kind: 'goal', id: 1, title: 'Become a capable engineer' },
      { kind: 'milestone', id: 2, title: 'Backend skills' },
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
    planned_minutes: 90,
    block_count: 1,
    ...overrides,
  }
}

function block(overrides: Partial<TimeBlock> = {}): TimeBlock {
  return {
    id: 11,
    task_id: 7,
    start_at: localToUtc(TODAY, '09:00'),
    end_at: localToUtc(TODAY, '10:30'),
    status: 'scheduled',
    provider: 'internal',
    external_event_id: null,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    minutes: 90,
    unconfirmed: false,
    overlaps: false,
    ...overrides,
  }
}

function today(blocks: ScheduledBlock[], extra: Partial<TodayQuests> = {}): TodayQuests {
  return { date: TODAY, blocks, unconfirmed: [], due_today: [], up_next: [], ...extra }
}

function renderInShell(node: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<Outlet context={{ asOf: TODAY, openLog: () => {} }} />}>
          <Route path="*" element={node} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
})
afterEach(cleanup)

/** Opens a session's menu on Home's This week card and picks an item. */
async function chooseFromMenu(item: string) {
  fireEvent.click(await screen.findByTestId('session-11'))
  const more = await screen.findByRole('button', {
    name: 'More for Write a CLI that parses CSV files',
  })
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  const menu = await screen.findByRole('menu')
  fireEvent.click(within(menu).getByRole('menuitem', { name: item }))
}

describe('Home: today’s sessions', () => {
  beforeEach(() => {
    vi.mocked(api.getTodayQuests).mockResolvedValue(today([{ block: block(), task: task() }]))
  })

  it('shows the session with its time range and parent path', async () => {
    renderInShell(<HomePage />)
    const block = await screen.findByTestId('session-11')
    expect(block).toHaveTextContent('09:00Write a CLI that parses CSV files')
    fireEvent.click(block)
    const row = screen.getByRole('region', { name: 'Session' })
    expect(row).toHaveTextContent('Become a capable engineer › Backend skills › Rust fundamentals')
    expect(row).toHaveTextContent('09:00–10:30')
  })

  it('Session done completes the block and never the task', async () => {
    renderInShell(<HomePage />)
    fireEvent.click(await screen.findByTestId('session-11'))
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Session done: Write a CLI that parses CSV files',
      }),
    )
    await waitFor(() => expect(api.completeTimeBlock).toHaveBeenCalledWith(11))
    expect(api.updateQuestTask).not.toHaveBeenCalled()
    expect(await screen.findByText(/stays open until you mark the outcome/)).toBeInTheDocument()
  })

  it('Outcome achieved asks the first time, then completes the task only', async () => {
    renderInShell(<HomePage />)
    await chooseFromMenu('Outcome achieved')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Complete the task?')).toBeInTheDocument()
    expect(api.updateQuestTask).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Complete task' }))
    await waitFor(() =>
      expect(api.updateQuestTask).toHaveBeenCalledWith(7, { status: 'completed' }),
    )
    expect(api.completeTimeBlock).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(OUTCOME_LEARNED_KEY)).toBe('1')
  })

  it('Outcome achieved skips the confirmation once learned', async () => {
    window.localStorage.setItem(OUTCOME_LEARNED_KEY, '1')
    renderInShell(<HomePage />)
    await chooseFromMenu('Outcome achieved')
    await waitFor(() =>
      expect(api.updateQuestTask).toHaveBeenCalledWith(7, { status: 'completed' }),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks whether a past session happened, and takes yes or no', async () => {
    const past = block({
      id: 3,
      start_at: localToUtc('2026-11-07', '18:00'),
      end_at: localToUtc('2026-11-07', '19:00'),
      unconfirmed: true,
    })
    vi.mocked(api.getTodayQuests).mockResolvedValue(
      today([], { unconfirmed: [{ block: past, task: task() }] }),
    )
    renderInShell(<HomePage />)
    await screen.findByText(/Did it happen\?/)
    const section = screen.getByRole('region', { name: 'Session' })
    expect(
      within(section).queryByRole('button', { name: /Outcome achieved/ }),
    ).not.toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: /^No,/ }))
    await waitFor(() => expect(api.missTimeBlock).toHaveBeenCalledWith(3))
    expect(api.cancelTimeBlock).not.toHaveBeenCalled()
    fireEvent.click(within(section).getByRole('button', { name: /^Yes,/ }))
    await waitFor(() => expect(api.completeTimeBlock).toHaveBeenCalledWith(3))
    expect(api.updateQuestTask).not.toHaveBeenCalled()
  })
})

describe('PlanGrid', () => {
  it('draws a block in its day column at its hour', () => {
    const item = {
      block: block({
        start_at: localToUtc('2026-11-11', '14:00'),
        end_at: localToUtc('2026-11-11', '15:30'),
      }),
      task: task(),
    }
    render(
      <PlanGrid
        days={weekDays('2026-11-09')}
        blocks={[item]}
        today={TODAY}
        showCancelled={false}
        onSlot={() => {}}
        onBlock={() => {}}
      />,
    )
    const wednesday = screen.getByTestId('day-2026-11-11')
    const drawn = within(wednesday).getByTestId('cal-block-11')
    expect(drawn.style.top).toBe(`${14 * HOUR_PX}px`)
    expect(drawn.style.height).toBe(`${1.5 * HOUR_PX}px`)
    expect(within(screen.getByTestId('day-2026-11-10')).queryByTestId('cal-block-11')).toBeNull()
  })

  it('hides cancelled blocks unless asked, and marks overlaps', () => {
    const cancelled = { block: block({ id: 1, status: 'cancelled' }), task: task() }
    const overlapping = { block: block({ id: 2, overlaps: true }), task: task() }
    const { rerender } = render(
      <PlanGrid
        days={weekDays('2026-11-09')}
        blocks={[cancelled, overlapping]}
        today={TODAY}
        showCancelled={false}
        onSlot={() => {}}
        onBlock={() => {}}
      />,
    )
    expect(screen.queryByTestId('cal-block-1')).toBeNull()
    expect(
      within(screen.getByTestId('cal-block-2')).getByRole('button', { name: /overlaps another/ }),
    ).toBeInTheDocument()
    rerender(
      <PlanGrid
        days={weekDays('2026-11-09')}
        blocks={[cancelled, overlapping]}
        today={TODAY}
        showCancelled
        onSlot={() => {}}
        onBlock={() => {}}
      />,
    )
    expect(screen.getByTestId('cal-block-1')).toHaveAttribute('data-status', 'cancelled')
  })

  it('opens an empty slot with its date and hour', () => {
    const onSlot = vi.fn()
    render(
      <PlanGrid
        days={weekDays('2026-11-09')}
        blocks={[]}
        today={TODAY}
        showCancelled={false}
        onSlot={onSlot}
        onBlock={() => {}}
      />,
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Plan a session on Tuesday 10 November at 16:00' }),
    )
    expect(onSlot).toHaveBeenCalledWith('2026-11-10', '16:00')
  })
})

describe('TimeBlockDialog', () => {
  const fixed = task()

  it('refuses an end before the start', async () => {
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        task={fixed}
        initial={{ date: TODAY, start: '10:00', end: '11:00' }}
        onSaved={() => {}}
      />,
    )
    expect(screen.getByText('Duration: 1h')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '09:30' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The end time must be after the start time.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan session' }))
    expect(api.createTimeBlock).not.toHaveBeenCalled()
  })

  it('creates the block in UTC from the local inputs', async () => {
    const onSaved = vi.fn()
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        task={fixed}
        initial={{ date: TODAY, start: '10:00', end: '11:15' }}
        onSaved={onSaved}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan session' }))
    await waitFor(() =>
      expect(api.createTimeBlock).toHaveBeenCalledWith({
        task_id: 7,
        start_at: localToUtc(TODAY, '10:00'),
        end_at: localToUtc(TODAY, '11:15'),
      }),
    )
    expect(onSaved).toHaveBeenCalled()
  })

  it('edits an existing block from its local time', async () => {
    const existing = block()
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        block={existing}
        task={fixed}
        onSaved={() => {}}
      />,
    )
    expect(screen.getByLabelText('From')).toHaveValue(utcToLocal(existing.start_at).time)
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '11:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save time' }))
    await waitFor(() =>
      expect(api.updateTimeBlock).toHaveBeenCalledWith(11, {
        start_at: localToUtc(TODAY, '09:00'),
        end_at: localToUtc(TODAY, '11:00'),
      }),
    )
  })

  it('keeps the length when the start changes, and ends a late session at midnight', async () => {
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        task={fixed}
        initial={{ date: TODAY, start: '10:00', end: '11:30' }}
        onSaved={() => {}}
      />,
    )
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '14:00' } })
    expect(screen.getByLabelText('To')).toHaveValue('15:30')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '22:30' } })
    expect(screen.getByLabelText('To')).toHaveValue('00:00')
    fireEvent.click(screen.getByRole('button', { name: 'Plan session' }))
    await waitFor(() =>
      expect(api.createTimeBlock).toHaveBeenCalledWith({
        task_id: 7,
        start_at: localToUtc(TODAY, '22:30'),
        end_at: localToUtc(addDays(TODAY, 1), '00:00'),
      }),
    )
  })

  it('opens a session that runs past midnight without calling it an error', () => {
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        block={block({
          start_at: localToUtc(TODAY, '23:00'),
          end_at: localToUtc(addDays(TODAY, 1), '01:00'),
        })}
        task={fixed}
        onSaved={() => {}}
      />,
    )
    expect(screen.getByText('Duration: 2h, ends the next day')).toBeInTheDocument()
  })

  it('picks a task from organized open tasks', async () => {
    vi.mocked(api.listQuestTasks).mockResolvedValue([
      task({ id: 1, title: 'Open task' }),
      task({ id: 2, title: 'Inbox task', inbox: true, path: [] }),
      task({ id: 3, title: 'Done task', status: 'completed' }),
    ])
    render(
      <TimeBlockDialog
        open
        onOpenChange={() => {}}
        initial={{ date: TODAY, start: '10:00' }}
        onSaved={() => {}}
      />,
    )
    const list = await screen.findByRole('listbox', { name: 'Tasks' })
    await within(list).findByText('Open task')
    expect(within(list).queryByText('Inbox task')).toBeNull()
    expect(within(list).queryByText('Done task')).toBeNull()
    fireEvent.click(within(list).getByText('Open task'))
    fireEvent.click(screen.getByRole('button', { name: 'Plan session' }))
    await waitFor(() =>
      expect(api.createTimeBlock).toHaveBeenCalledWith(expect.objectContaining({ task_id: 1 })),
    )
  })
})

describe('TaskTimeBlocks', () => {
  it('lists sessions with planned time against the estimate', async () => {
    vi.mocked(api.getQuestTask).mockResolvedValue({ ...task(), blocks: [block()] })
    const onChanged = vi.fn()
    render(<TaskTimeBlocks taskId={7} onChanged={onChanged} />)
    expect(await screen.findByTestId('planned-effort')).toHaveTextContent(
      '1h 30m planned · estimate 3h',
    )
    fireEvent.click(screen.getByRole('button', { name: /^Session done/ }))
    await waitFor(() => expect(api.completeTimeBlock).toHaveBeenCalledWith(11))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.updateQuestTask).not.toHaveBeenCalled()
  })

  it('does not schedule a completed task', async () => {
    vi.mocked(api.getQuestTask).mockResolvedValue({
      ...task({ status: 'completed', completed_at: '2026-11-08T10:00:00Z' }),
      blocks: [],
    })
    render(<TaskTimeBlocks taskId={7} />)
    expect(await screen.findByRole('button', { name: /Schedule/ })).toBeDisabled()
    expect(screen.getByText('Reopen the task to plan more sessions.')).toBeInTheDocument()
  })
})
