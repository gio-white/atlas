// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Ambition, GoalTree, MainQuests, QuestGoal } from '@/lib/api'

import { chapter, milestone, sideQuest, task } from './testFixtures'

const ambition = { id: 1, title: 'Grow as an engineer', progress: 0.2 } as Ambition
const goal = { id: 5, title: 'Move to Copenhagen', progress: 0.5 } as QuestGoal
const main: MainQuests = {
  ambitions: [{ ambition, goals: [goal], tasks: [] }],
  independent_goals: [],
}
const goalTree: GoalTree = {
  goal,
  milestones: [
    {
      milestone: milestone(7, 'Learn Rust'),
      chapters: [{ chapter: chapter(9, 'Async'), tasks: [task(11, 'Write a server')] }],
      tasks: [],
    },
  ],
  tasks: [],
}

const api = vi.hoisted(() => ({
  getMainQuests: vi.fn(),
  getSideQuestsView: vi.fn(),
  getGoalTree: vi.fn(),
  getSideQuestTree: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { QuestMap } from './QuestMap'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderMap(entry: string, selected: { kind: 'goal'; id: number } | null) {
  api.getMainQuests.mockResolvedValue(main)
  api.getSideQuestsView.mockResolvedValue({
    side_quests: [sideQuest(3, 'Tax declaration')],
    standalone_tasks: [],
  })
  api.getGoalTree.mockResolvedValue(goalTree)
  api.getSideQuestTree.mockResolvedValue({
    side_quest: sideQuest(3, 'Tax declaration'),
    chapters: [],
    tasks: [],
  })
  render(
    <MemoryRouter initialEntries={[entry]}>
      <QuestMap selected={selected} />
    </MemoryRouter>,
  )
}

describe('QuestMap', () => {
  it("highlights the page's item and opens the levels down to it", async () => {
    renderMap('/quests/goals/5', { kind: 'goal', id: 5 })
    const current = await screen.findByRole('link', { current: 'location' })
    expect(current).toHaveTextContent('Move to Copenhagen')
    expect(current).toHaveAttribute('href', '/quests/goals/5')
    // The goal is selected, so its milestone shows; the chapter inside stays folded.
    expect(screen.getByRole('link', { name: /Learn Rust/ })).toHaveAttribute(
      'href',
      '/quests/goals/5#milestone-7',
    )
    expect(screen.queryByRole('link', { name: /Async/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Tax declaration/ })).toBeInTheDocument()
  })

  it('narrows the selection to a #kind-id address and opens its ancestors', async () => {
    renderMap('/quests/goals/5#chapter-9', { kind: 'goal', id: 5 })
    const current = await screen.findByRole('link', { current: 'location' })
    expect(current).toHaveTextContent('Async')
    expect(screen.getByRole('link', { name: /Write a server/ })).toBeInTheDocument()
  })

  it('folds and opens a branch', async () => {
    renderMap('/quests', null)
    const fold = await screen.findByRole('button', { name: 'Fold Grow as an engineer' })
    fireEvent.click(fold)
    expect(screen.queryByRole('link', { name: /Move to Copenhagen/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open Grow as an engineer' }))
    expect(screen.getByRole('link', { name: /Move to Copenhagen/ })).toBeInTheDocument()
  })
})
