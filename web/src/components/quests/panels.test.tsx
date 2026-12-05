// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { QuestTime, ScheduledBlock } from '@/lib/api'

import { QuestTimePanel } from './QuestTimePanel'
import { SideQuestStatus } from './SideQuestStatus'
import { sideQuest, task } from './testFixtures'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function session(id: number, start: string, status: ScheduledBlock['block']['status']) {
  return {
    block: {
      id,
      task_id: 5,
      start_at: start,
      end_at: new Date(new Date(start).getTime() + 90 * 60_000).toISOString(),
      status,
      provider: 'internal',
      external_event_id: null,
      created_at: '2026-11-01T09:00:00Z',
      updated_at: '2026-11-01T09:00:00Z',
      minutes: 90,
      unconfirmed: false,
      overlaps: false,
    },
    task: task(5, `Task for ${id}`),
  } satisfies ScheduledBlock
}

function renderTime(time: QuestTime, nextAction = task(9, 'Draft the outline')) {
  const load = vi.fn(async () => time)
  render(
    <MemoryRouter>
      <QuestTimePanel load={load} version={0} nextAction={nextAction} onChanged={vi.fn()} />
    </MemoryRouter>,
  )
  return load
}

describe('Time and sessions', () => {
  it('shows time logged, the estimate left, and the sessions newest first', async () => {
    renderTime({
      logged_minutes: 150,
      estimate_left_minutes: 240,
      unestimated_tasks: 2,
      sessions: [
        session(2, '2026-11-20T12:00:00Z', 'scheduled'),
        session(1, '2026-11-18T12:00:00Z', 'completed'),
      ],
    })
    const panel = await screen.findByRole('region', { name: 'Time and sessions' })
    await waitFor(() => expect(within(panel).getByText('2h 30m')).toBeInTheDocument())
    expect(within(panel).getByText('4h')).toBeInTheDocument()
    expect(within(panel).getByText('2 open tasks have no estimate')).toBeInTheDocument()
    const rows = within(panel).getAllByRole('button', { name: /Task for/ })
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      expect.stringContaining('Task for 2'),
      expect.stringContaining('Task for 1'),
    ])
    expect(within(panel).getByText('Planned')).toBeInTheDocument()
    expect(within(panel).getByText('Session done')).toBeInTheDocument()
  })

  it('says when nothing is logged or left, and plans a session for the next action', async () => {
    renderTime({ logged_minutes: 0, estimate_left_minutes: 0, unestimated_tasks: 0, sessions: [] })
    const panel = await screen.findByRole('region', { name: 'Time and sessions' })
    await waitFor(() => expect(within(panel).getByText('None yet')).toBeInTheDocument())
    expect(within(panel).getByText('Nothing left')).toBeInTheDocument()
    expect(within(panel).getByText('No sessions yet.')).toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: 'Plan a session' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Draft the outline')).toBeInTheDocument()
  })

  it('shows six sessions until asked for all', async () => {
    const sessions = Array.from({ length: 8 }, (_, index) =>
      session(index + 1, `2026-11-${10 + index}T12:00:00Z`, 'completed'),
    )
    renderTime({ logged_minutes: 720, estimate_left_minutes: 0, unestimated_tasks: 0, sessions })
    const panel = await screen.findByRole('region', { name: 'Time and sessions' })
    await waitFor(() =>
      expect(within(panel).getAllByRole('button', { name: /Task for/ })).toHaveLength(6),
    )
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all 8' }))
    expect(within(panel).getAllByRole('button', { name: /Task for/ })).toHaveLength(8)
  })
})

describe('Side quests status', () => {
  it('shows the counts, the most urgent task, and the next deadline', () => {
    render(
      <MemoryRouter>
        <SideQuestStatus
          view={{
            side_quests: [
              sideQuest(1, 'Taxes', { done_tasks: 2, total_tasks: 5, due_on: '2026-12-20' }),
            ],
            standalone_tasks: [
              task(20, 'Call the bank', { priority: 'high', due_on: '2026-12-08' }),
              task(21, 'Old errand', { status: 'completed' }),
            ],
          }}
        />
      </MemoryRouter>,
    )
    const panel = screen.getByRole('region', { name: 'Status' })
    expect(within(panel).getByText('2 of 5 tasks done')).toBeInTheDocument()
    expect(within(panel).getByText('1 of 2')).toBeInTheDocument()
    const [urgent, deadline] = within(panel).getAllByRole('button', { name: /Call the bank/ })
    expect(urgent).toHaveTextContent('High priority · Due 8 Dec 2026')
    expect(deadline).toHaveTextContent('Call the bankDue 8 Dec 2026')
    expect(within(panel).getAllByText('Due 8 Dec 2026')).toHaveLength(1)
  })

  it('says when nothing is urgent or dated', () => {
    render(
      <MemoryRouter>
        <SideQuestStatus view={{ side_quests: [], standalone_tasks: [] }} />
      </MemoryRouter>,
    )
    expect(screen.getByText('No high-priority tasks open.')).toBeInTheDocument()
    expect(screen.getByText('Nothing has a due date.')).toBeInTheDocument()
  })
})
