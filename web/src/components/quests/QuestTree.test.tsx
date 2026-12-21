// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  updateQuestTask: vi.fn(),
  getQuestTask: vi.fn(),
  createChapter: vi.fn(),
  createQuestTask: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { QuestTree } from './QuestTree'
import { TaskDrawerProvider } from './TaskDrawer'
import { chapter, task } from './testFixtures'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderTree(onChanged = vi.fn()) {
  render(
    <MemoryRouter>
      <TaskDrawerProvider onChanged={onChanged}>
        <QuestTree
          parent={{ kind: 'milestone', id: 1, title: 'Learn Rust' }}
          chapters={[
            {
              chapter: chapter(10, 'Fundamentals', {
                state: 'in_progress',
                progress: 0.5,
                done_tasks: 1,
                total_tasks: 2,
                weight_share: 0.4,
              }),
              tasks: [
                task(1, 'Ownership', { status: 'completed', weight_share: 0.5 }),
                task(2, 'Write a CLI', { status: 'in_progress', weight_share: 0.5 }),
              ],
            },
            {
              chapter: chapter(11, 'Async Rust', {
                state: 'empty',
                progress: null,
                weight_share: 0.4,
              }),
              tasks: [],
            },
          ]}
          tasks={[task(3, 'Pick a Rust book', { weight_share: 0.2 })]}
          onChanged={onChanged}
        />
      </TaskDrawerProvider>
    </MemoryRouter>,
  )
  return onChanged
}

describe('QuestTree', () => {
  it('shows chapters as groups of tasks, then the other tasks, with one add line', () => {
    renderTree()

    const chapters = screen.getAllByTestId('chapter')
    expect(chapters).toHaveLength(2)

    const fundamentals = within(chapters[0])
    expect(fundamentals.getByText('Fundamentals')).toBeTruthy()
    // A chapter is a grouping: no level tag, no state chip, no share.
    const header = within(chapters[0].querySelector('header') as HTMLElement)
    expect(header.queryByText('In progress')).toBeNull()
    expect(header.queryByText('Chapter')).toBeNull()
    expect(fundamentals.queryByText('40%')).toBeNull()
    expect(fundamentals.getByText('1 of 2 tasks done')).toBeTruthy()
    expect(fundamentals.getAllByTestId('task-row')).toHaveLength(2)
    expect(fundamentals.getByRole('button', { name: 'Reopen Ownership' })).toBeTruthy()

    const empty = within(chapters[1])
    expect(empty.queryAllByTestId('task-row')).toHaveLength(0)
    expect(empty.getByText('No tasks in this chapter yet.')).toBeTruthy()

    expect(screen.getByRole('heading', { name: 'Other tasks' })).toBeTruthy()
    expect(screen.getByText('Pick a Rust book')).toBeTruthy()
    // Shares are hidden unless a weight was set.
    expect(screen.queryByText(/Counts/)).toBeNull()
    expect(screen.getAllByRole('textbox', { name: 'Add to this milestone' })).toHaveLength(1)
  })

  it('adds a chapter when the line starts with #', async () => {
    api.createChapter.mockResolvedValue(chapter(12, 'Testing'))
    const onChanged = renderTree()

    const line = screen.getByRole('textbox', { name: 'Add to this milestone' })
    fireEvent.change(line, { target: { value: '# Testing' } })
    fireEvent.submit(line.closest('form') as HTMLFormElement)

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.createChapter).toHaveBeenCalledWith({ title: 'Testing', milestone_id: 1 })
  })

  it('shows a set weight as how much the task counts', () => {
    render(
      <MemoryRouter>
        <TaskDrawerProvider onChanged={vi.fn()}>
          <QuestTree
            parent={{ kind: 'milestone', id: 1, title: 'Learn Rust' }}
            chapters={[]}
            tasks={[task(4, 'Read the book', { weight: 60, weight_share: 0.6 })]}
            onChanged={vi.fn()}
          />
        </TaskDrawerProvider>
      </MemoryRouter>,
    )
    expect(screen.getByText('Counts 60%')).toBeTruthy()
  })

  it('completes a task only through its explicit checkbox', async () => {
    api.updateQuestTask.mockResolvedValue(task(3, 'Pick a Rust book', { status: 'completed' }))
    const onChanged = renderTree()

    fireEvent.click(screen.getByRole('button', { name: 'Mark Pick a Rust book done' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.updateQuestTask).toHaveBeenCalledWith(3, { status: 'completed' })
  })
})
