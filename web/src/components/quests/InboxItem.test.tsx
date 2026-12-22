// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MainQuests, QuestGoal } from '@/lib/api'
import { INBOX_CHANGED_EVENT } from '@/lib/quests'

const api = vi.hoisted(() => ({
  getInbox: vi.fn(),
  listCaptures: vi.fn(),
  listNotes: vi.fn(),
  createCapture: vi.fn(),
  updateCaptureItem: vi.fn(),
  approveCaptureItem: vi.fn(),
  createQuestTask: vi.fn(),
  organizeTask: vi.fn(),
  updateQuestTask: vi.fn(),
  getMainQuests: vi.fn(),
  getSideQuestsView: vi.fn(),
  getGoalTree: vi.fn(),
  getSideQuestTree: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { capture, captureItem } from '@/components/capture/testFixtures'
import { InboxPage } from '@/pages/quests/InboxPage'

import { chapter, milestone, task } from './testFixtures'

beforeEach(() => {
  api.listCaptures.mockResolvedValue([])
  api.listNotes.mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const inboxTask = task(42, 'Look into climbing gyms', { inbox: true, organized_at: null })
const goal = { id: 5, title: 'Get stronger' } as QuestGoal

function mockHierarchy() {
  const main: MainQuests = { ambitions: [], independent_goals: [goal] }
  api.getMainQuests.mockResolvedValue(main)
  api.getSideQuestsView.mockResolvedValue({ side_quests: [], standalone_tasks: [] })
  api.getGoalTree.mockResolvedValue({
    goal,
    milestones: [
      {
        milestone: milestone(7, 'Climb twice a week'),
        chapters: [{ chapter: chapter(9, 'Find a gym'), tasks: [] }],
        tasks: [],
      },
    ],
    tasks: [],
  })
}

describe('Inbox', () => {
  it('captures typed text, shows the items it became, and files one on approve', async () => {
    api.getInbox.mockResolvedValue({ count: 0, tasks: [] })
    const proposed = capture()
    let onServer: unknown[] = []
    api.listCaptures.mockImplementation(async () => onServer)
    api.createCapture.mockImplementation(async () => {
      onServer = [proposed]
      return capture({ status: 'parsing', items: [] })
    })
    api.updateCaptureItem.mockResolvedValue(
      capture({
        items: [
          captureItem({
            place: { kind: 'goal', key: '2', label: 'Move to Copenhagen', score: null },
          }),
        ],
      }),
    )
    api.approveCaptureItem.mockImplementation(async () => {
      onServer = []
      return capture({ needs_review: false, items: [captureItem({ state: 'approved' })] })
    })
    const changed = vi.fn()
    window.addEventListener(INBOX_CHANGED_EVENT, changed)
    render(
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>,
    )

    const box = screen.getByLabelText('Tell Atlas')
    fireEvent.change(box, { target: { value: '  send the tax documents by friday ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Capture' }))

    await waitFor(() =>
      expect(api.createCapture).toHaveBeenCalledWith('send the tax documents by friday'),
    )
    expect(changed).toHaveBeenCalled()
    const title = await screen.findByLabelText('Title')
    expect((title as HTMLInputElement).value).toBe('Send the tax documents')
    expect(
      screen.getByRole('button', { name: 'Tax declaration' }).getAttribute('aria-pressed'),
    ).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Move to Copenhagen' }))
    await waitFor(() =>
      expect(api.updateCaptureItem).toHaveBeenCalledWith(1, { place_kind: 'goal', place_key: '2' }),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Send the tax documents' }))
    await screen.findByText('Filed')
    expect(api.approveCaptureItem).toHaveBeenCalledWith(1)
    window.removeEventListener(INBOX_CHANGED_EVENT, changed)
  })

  it('keeps looking at a running capture until it is split', async () => {
    api.getInbox.mockResolvedValue({ count: 0, tasks: [] })
    const running = capture({ status: 'parsing', items: [] })
    // The first look and two more find it still running.
    api.listCaptures.mockResolvedValue([capture()])
    for (let i = 0; i < 3; i++) api.listCaptures.mockResolvedValueOnce([running])
    render(
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Splitting into items…')).toBeTruthy()
    expect(await screen.findByLabelText('Title', undefined, { timeout: 3000 })).toBeTruthy()
    expect(api.listCaptures).toHaveBeenCalledTimes(4)
  })

  it('files the same task into a milestone picked by search', async () => {
    api.getInbox.mockResolvedValueOnce({ count: 1, tasks: [inboxTask] })
    api.getInbox.mockResolvedValue({ count: 0, tasks: [] })
    api.organizeTask.mockResolvedValue({ ...inboxTask, blocks: [] })
    mockHierarchy()
    render(
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: /File/ }))
    const search = await screen.findByLabelText('Search quests')
    await screen.findByText('Climb twice a week')
    // Chapters are groups inside a milestone, not places to file into.
    expect(screen.queryByText('Find a gym')).toBeNull()
    fireEvent.change(search, { target: { value: 'climb' } })
    fireEvent.click(screen.getByRole('button', { name: /Climb twice a week/ }))

    await waitFor(() => expect(api.organizeTask).toHaveBeenCalledTimes(1))
    // Identity kept: the Inbox task's own id is organized, nothing is created or deleted.
    expect(api.organizeTask).toHaveBeenCalledWith(42, { parent_kind: 'milestone', parent_id: 7 })
    expect(api.createQuestTask).not.toHaveBeenCalled()
    expect(await screen.findByText('Sorted into Climb twice a week.')).toBeTruthy()
    expect(await screen.findByText('Inbox zero')).toBeTruthy()
  })

  it('keeps a task as a one-off without a parent', async () => {
    api.getInbox.mockResolvedValue({ count: 1, tasks: [inboxTask] })
    api.organizeTask.mockResolvedValue({ ...inboxTask, blocks: [] })
    render(
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>,
    )

    mockHierarchy()
    fireEvent.click(await screen.findByRole('button', { name: /File/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Keep it as a one-off task' }))

    await waitFor(() => expect(api.organizeTask).toHaveBeenCalledWith(42, { standalone: true }))
  })
})
