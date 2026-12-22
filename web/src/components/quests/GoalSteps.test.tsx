// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listAmbitions: vi.fn(),
  createQuestGoal: vi.fn(),
  createMilestone: vi.fn(),
  createQuestTask: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { GoalSteps } from './GoalSteps'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('GoalSteps', () => {
  it('creates the goal, its milestones, and their first tasks in three steps', async () => {
    api.listAmbitions.mockResolvedValue([])
    api.createQuestGoal.mockResolvedValue({ id: 5 })
    api.createMilestone.mockResolvedValue({ id: 8 })
    api.createQuestTask.mockResolvedValue({ id: 1 })
    const onCreated = vi.fn()
    const onDraft = vi.fn()
    render(
      <MemoryRouter>
        <GoalSteps onDraft={onDraft} onCancel={vi.fn()} onCreated={onCreated} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('alert').textContent).toBe('Give the goal a title.')

    fireEvent.change(screen.getByLabelText('What do you want to reach?'), {
      target: { value: 'Move to Copenhagen' },
    })
    fireEvent.change(screen.getByLabelText('Why it matters (optional)'), {
      target: { value: 'Closer to family' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.change(screen.getByLabelText('Done means (optional)'), {
      target: { value: 'Signed a lease' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.change(screen.getByLabelText('First steps (optional)'), {
      target: { value: 'Find a flat\n  Set a budget\nBook a visit' },
    })
    expect(screen.getByRole('list', { name: 'What will be created' })).toBeTruthy()
    // The map hears the goal as it is written, so its branch can grow beside the steps.
    expect(onDraft).toHaveBeenLastCalledWith({
      title: 'Move to Copenhagen',
      ambitionId: null,
      steps: [
        { title: 'Find a flat', tasks: ['Set a budget'] },
        { title: 'Book a visit', tasks: [] },
      ],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create goal' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(5))
    expect(api.createQuestGoal).toHaveBeenCalledWith({
      title: 'Move to Copenhagen',
      description: 'Closer to family',
      success_description: 'Signed a lease',
      due_on: null,
      ambition_id: null,
    })
    expect(api.createMilestone).toHaveBeenCalledWith({ title: 'Find a flat', goal_id: 5 })
    expect(api.createQuestTask).toHaveBeenCalledWith({
      title: 'Set a budget',
      parent_kind: 'milestone',
      parent_id: 8,
    })
    expect(api.createQuestTask).toHaveBeenCalledWith({
      title: 'Book a visit',
      parent_kind: 'goal',
      parent_id: 5,
    })
  })
})
