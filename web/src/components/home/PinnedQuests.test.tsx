// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PinnedGoal, PinnedGoals, QuestGoal } from '@/lib/api'
import { outlook, roadStops } from '@/lib/pinnedQuests'

const api = vi.hoisted(() => ({ updateQuestTask: vi.fn(), pinGoals: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { PinnedQuests } from './PinnedQuests'

const TODAY = '2026-11-12'

const goal = (id: number, extra: Partial<QuestGoal> = {}) =>
  ({
    id,
    title: `Goal ${id}`,
    progress: 0.4,
    ambition_id: null,
    next_action: null,
    description: null,
    success_description: null,
    due_on: null,
    ...extra,
  }) as QuestGoal

const pinned = (id: number, extra: Partial<PinnedGoal> = {}, of: Partial<QuestGoal> = {}) =>
  ({
    goal: goal(id, of),
    milestones: [],
    activity: { last_worked_on: '2026-11-11', quiet_days: 1, warmth: 'warm' },
    next_adds: null,
    sessions: [],
    weeks: [0, 0, 0, 60, 120, 60].map((minutes, i) => ({ start: `2026-10-0${i + 1}`, minutes })),
    planned_minutes: 0,
    done_minutes: 0,
    gained: 0,
    started_on: '2026-10-01',
    forecast: null,
    ...extra,
  }) as PinnedGoal

function show(quests: PinnedGoals | null) {
  const onChanged = vi.fn(async () => {})
  render(
    <MemoryRouter>
      <PinnedQuests quests={quests} asOf={TODAY} search="on=2026-11-12" onChanged={onChanged} />
    </MemoryRouter>,
  )
  return onChanged
}
const view = (list: PinnedGoal[], extra: Partial<PinnedGoals> = {}): PinnedGoals => ({
  chosen: true,
  pinned: list,
  others: [],
  ambitions: [],
  ...extra,
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('pinned quests, worded and placed', () => {
  it('says when it is done at this pace, against its date, or why it cannot', () => {
    const at = (extra: Partial<PinnedGoal>, of?: Partial<QuestGoal>) =>
      outlook(pinned(1, extra, of), TODAY)
    expect(at({ forecast: { on: '2027-03-15', days_late: -35 } })).toEqual({
      text: 'Done by 15 Mar, 5 weeks early',
      tone: 'good',
    })
    expect(at({ forecast: { on: '2028-03-15', days_late: 3 } })).toEqual({
      text: 'Done by 15 Mar 2028, 3 days late',
      tone: 'warn',
    })
    const cold = { last_worked_on: '2026-10-27', quiet_days: 16, warmth: null }
    expect(at({ activity: cold }).text).toBe('Going cold, 2 weeks')
    expect(at({ activity: { ...cold, last_worked_on: null } }).text).toBe('Not started yet')
    expect(at({}, { progress: null }).text).toBe('Not broken down yet')
    expect(at({}, { progress: 1 }).tone).toBe('good')
  })

  it('puts finished milestones before today, the rest after it, and dates in time', () => {
    const milestones = [
      { id: 1, title: 'Read', status: 'completed', progress: 1 },
      { id: 2, title: 'Build', status: 'active', progress: 0.5 },
    ] as PinnedGoal['milestones']
    const stops = roadStops(
      pinned(
        1,
        { milestones, forecast: { on: '2026-12-10', days_late: -21 } },
        { due_on: '2026-12-31' },
      ),
      TODAY,
    )
    const at = Object.fromEntries(stops.map((stop) => [stop.key, stop.at]))
    expect(at['milestone-1']).toBeLessThan(at.today)
    expect(at['milestone-2']).toBeGreaterThan(at.today)
    expect(at.target).toBe(1)
  })
})

describe('PinnedQuests', () => {
  it('says everything about each goal in its own line', () => {
    const milestones = [
      { id: 1, title: 'Read', status: 'completed', progress: 1 },
      { id: 2, title: 'Build', status: 'active', progress: 0.5 },
    ] as PinnedGoal['milestones']
    show(
      view([
        pinned(1, { milestones, done_minutes: 90, planned_minutes: 150 }, { due_on: '2026-12-31' }),
        pinned(2, { activity: { last_worked_on: '2026-10-27', quiet_days: 16, warmth: null } }),
      ]),
    )
    const [first, second] = within(screen.getByRole('list', { name: 'Pinned goals' })).getAllByRole(
      'listitem',
    )
    expect(first).toHaveTextContent('40%')
    expect(within(first).getByText('Build')).toBeInTheDocument()
    expect(within(first).getByText('31 Dec')).toBeInTheDocument()
    expect(within(first).getByText('1h 30m of 2h 30m done this week')).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Goal 1' })).toHaveAttribute(
      'href',
      '/quests?on=2026-11-12#goal-1',
    )
    expect(second).toHaveAttribute('data-cold')
    expect(within(second).getByText('Going cold, 2 weeks')).toHaveClass('text-warn')
    expect(within(second).getByText('No next step yet')).toBeInTheDocument()
  })

  it('says so when a next step cannot be ticked off', async () => {
    api.updateQuestTask.mockRejectedValue(new Error('offline'))
    const next_action = { id: 9, title: 'Book a trip' } as QuestGoal['next_action']
    show(view([pinned(4, {}, { next_action })]))
    fireEvent.click(screen.getByRole('button', { name: 'Done: Book a trip' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t mark that done')
  })

  it('ticks the next step off and reloads', async () => {
    api.updateQuestTask.mockResolvedValue({})
    const next_action = { id: 9, title: 'Book a trip' } as QuestGoal['next_action']
    const onChanged = show(view([pinned(4, { next_adds: 0.08 }, { next_action })]))
    expect(screen.getByTitle('Book a trip, adds 8%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start focus: Book a trip' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Done: Book a trip' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.updateQuestTask).toHaveBeenCalledWith(9, { status: 'completed' })
  })

  it('pins, unpins and orders goals, and puts them back when it cannot save', async () => {
    api.pinGoals.mockResolvedValue(undefined)
    show(view([pinned(1), pinned(2)], { others: [goal(3), goal(4)] }))
    fireEvent.click(screen.getByRole('button', { name: /Prioritise/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Goal 2 up' }))
    expect(api.pinGoals).toHaveBeenLastCalledWith([2, 1])
    fireEvent.click(screen.getByRole('button', { name: 'Pin Goal 3' }))
    expect(api.pinGoals).toHaveBeenLastCalledWith([2, 1, 3])
    expect(screen.getByRole('button', { name: 'Pin Goal 4' })).toBeDisabled()
    api.pinGoals.mockRejectedValue(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Unpin Goal 2' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save')
    expect(screen.getByRole('button', { name: 'Unpin Goal 2' })).toBeInTheDocument()
  })

  it('offers to add a goal when there are none, and says when it cannot load', () => {
    show(view([]))
    expect(screen.getByRole('link', { name: 'Add a goal' })).toHaveAttribute(
      'href',
      '/quests?on=2026-11-12',
    )
    cleanup()
    show(null)
    expect(screen.getByRole('status')).toHaveTextContent('Couldn’t load this right now.')
  })
})
