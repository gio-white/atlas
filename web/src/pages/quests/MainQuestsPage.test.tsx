// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { questMap, task } from '@/components/quests/testFixtures'

const api = vi.hoisted(() => ({
  getQuestMap: vi.fn(),
  updateQuestTask: vi.fn(),
  listAmbitions: vi.fn(),
  completeMilestone: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { ToMap } from '@/components/shell/Redirect'
import { MainQuestsPage } from './MainQuestsPage'

/** The window's width decides between columns, the docked pane, and the phone's list. */
function setWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const least = /min-width: (\d+)px/.exec(query)
    return {
      matches: least !== null && width >= Number(least[1]),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }
  }) as unknown as typeof window.matchMedia
}

function Address() {
  const { pathname, search, hash } = useLocation()
  return <p data-testid="address">{pathname + search + hash}</p>
}

async function open(at = '/quests') {
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/quests" element={<MainQuestsPage />} />
        <Route path="/quests/goals/:id" element={<ToMap kind="goal" />} />
        <Route path="/quests/ambitions/:id" element={<ToMap kind="ambition" />} />
      </Routes>
      <Address />
    </MemoryRouter>,
  )
  await screen.findByRole('group', { name: 'Level of detail' })
}

const address = () => screen.getByTestId('address').textContent
const details = () => screen.getByRole('complementary', { name: 'Details' })

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  setWidth(1440)
  api.getQuestMap.mockResolvedValue(questMap())
  api.listAmbitions.mockResolvedValue([])
  api.updateQuestTask.mockResolvedValue({})
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('MainQuestsPage', () => {
  it('shows the first ambition as a map, with its details beside it', async () => {
    await open()
    expect(within(details()).getByRole('heading', { name: 'Better engineer' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Milestone: Learn Rust/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Task: Write a parser/ })).toBeTruthy()
    // The rest of the milestone waits behind its dots.
    expect(screen.queryByRole('button', { name: /^Task: Handle errors/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '1 more' }))
    expect(screen.getByRole('button', { name: /^Task: Handle errors/ })).toBeTruthy()
  })

  it('opens the details of what you choose and says what finishing it adds', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: /^Milestone: Learn Rust/ }))
    expect(address()).toBe('/quests#milestone-1')
    const adds = within(details()).getByRole('region', { name: 'What finishing this adds' })
    expect(adds.textContent).toContain('+33% to the goal')
    expect(adds.textContent).toContain('+17% to the ambition')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(address()).toBe('/quests')
  })

  it('opens a link to a folded task with its branch open', async () => {
    await open('/quests#task-3')
    expect(screen.getByRole('button', { name: /^Task: Handle errors/ })).toBeTruthy()
  })

  it('sends the old goal and ambition pages to the map', async () => {
    await open('/quests/goals/1')
    expect(address()).toBe('/quests#goal-1')
    cleanup()
    await open('/quests/goals/1#milestone-2')
    expect(address()).toBe('/quests#milestone-2')
    cleanup()
    await open('/quests/ambitions/1')
    expect(address()).toBe('/quests#ambition-1')
  })

  it('says so when a link leads to something that is gone', async () => {
    await open('/quests#goal-99')
    expect(screen.getByRole('status').textContent).toContain('no longer exists')
  })

  it('ticks a task from the map', async () => {
    await open()
    const map = screen.getByRole('button', { name: /^Task: Weekly review/ }).parentElement
    if (map === null) throw new Error('the task has no row')
    fireEvent.click(within(map).getByRole('button', { name: 'Mark Weekly review done' }))
    await waitFor(() =>
      expect(api.updateQuestTask).toHaveBeenCalledWith(5, { status: 'completed' }),
    )
    await waitFor(() => expect(api.getQuestMap).toHaveBeenCalledTimes(2))
  })

  it('offers to finish a milestone when its last task is done, then says it is reached', async () => {
    const done = questMap()
    const step = done.ambitions[0].goals[0].milestones[1]
    step.tasks = [task(4, 'CV', { status: 'completed' })]
    step.milestone = { ...step.milestone, eligible: true, progress: 1 }
    const reached = structuredClone(done)
    reached.ambitions[0].goals[0].milestones[1].milestone.status = 'completed'
    api.getQuestMap.mockResolvedValueOnce(questMap()).mockResolvedValueOnce(done)
    api.getQuestMap.mockResolvedValue(reached)
    api.completeMilestone.mockResolvedValue({})
    await open()
    // Nothing is celebrated for just opening the page.
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mark CV done' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mark it reached' }))
    expect(api.completeMilestone).toHaveBeenCalledWith(2, false)
    expect(await screen.findByText('Milestone reached')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Milestone reached')).toBeNull()
  })

  it('starts the timer on the next step, with its name', async () => {
    await open()
    fireEvent.click(within(details()).getByRole('button', { name: 'Start focus' }))
    expect(address()).toBe('/focus?mode=timer&for=Write+a+parser&minutes=25')
  })

  it('walks the map with the arrow keys', async () => {
    await open()
    const goal = screen.getByRole('button', { name: /^Goal: Land a job/ })
    goal.focus()
    fireEvent.keyDown(goal, { key: 'ArrowLeft' })
    expect(address()).toBe('/quests#milestone-1')
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
    expect(address()).toBe('/quests#milestone-2')
  })

  it('moves when dragged, also from an item, without pressing it', async () => {
    const scrollTo = vi.fn()
    Object.assign(HTMLElement.prototype, { scrollTo, setPointerCapture: vi.fn() })
    await open()
    const card = screen.getByRole('button', { name: /^Milestone: Learn Rust/ })
    const press = { button: 0, buttons: 1, pointerType: 'mouse', pointerId: 1 }
    fireEvent.pointerDown(card, { ...press, clientX: 300, clientY: 200 })
    fireEvent.pointerMove(card, { ...press, clientX: 302, clientY: 200 })
    expect(scrollTo).not.toHaveBeenCalled()
    fireEvent.pointerMove(card, { ...press, clientX: 240, clientY: 230 })
    expect(scrollTo).toHaveBeenCalledWith({ left: 60, top: -30, behavior: 'instant' })
    fireEvent.pointerUp(card, { ...press, buttons: 0 })
    fireEvent.click(card)
    expect(address()).toBe('/quests')
    // The next press is a press again.
    fireEvent.pointerDown(card, { ...press, clientX: 240, clientY: 230 })
    fireEvent.pointerUp(card, { ...press, buttons: 0 })
    fireEvent.click(card)
    expect(address()).toBe('/quests#milestone-1')
  })

  it('fills the tab, with the details only when you choose something, until Escape', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Fill the tab' }))
    expect(screen.queryByRole('complementary', { name: 'Details' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Milestone: Learn Rust/ }))
    expect(details()).toBeTruthy()
    const fill = () => screen.getByRole('button', { name: 'Fill the tab' })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(address()).toBe('/quests')
    expect(fill().getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(fill().getAttribute('aria-pressed')).toBe('false')
    expect(details()).toBeTruthy()
  })

  it('shows the same items as a table, with a search over all of them', async () => {
    await open('/quests?view=table')
    expect(screen.getByRole('row', { name: /Land a job/ })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^Find an ambition/), { target: { value: 'errors' } })
    expect(screen.getAllByRole('row')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Handle errors' }))
    expect(address()).toBe('/quests?view=table#task-3')
  })

  it('draws the goal you are writing on the map before it is saved', async () => {
    await open()
    fireEvent.click(within(details()).getByRole('button', { name: 'New goal' }))
    fireEvent.change(screen.getByLabelText('What do you want to reach?'), {
      target: { value: 'Give a talk' },
    })
    expect(await screen.findByRole('button', { name: /^Goal: Give a talk/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: /^Goal: Give a talk/ })).toBeNull()
  })

  it('is one nested list on a phone, with the details only when you ask', async () => {
    setWidth(390)
    await open()
    expect(screen.queryByRole('complementary', { name: 'Details' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Goal: Land a job/ }))
    expect(within(details()).getByRole('heading', { name: 'Land a job' })).toBeTruthy()
    fireEvent.click(within(details()).getByRole('button', { name: 'Close details' }))
    expect(screen.queryByRole('complementary', { name: 'Details' })).toBeNull()
  })

  it('invites a first ambition or goal when there is nothing yet', async () => {
    api.getQuestMap.mockResolvedValue({ ambitions: [], independent_goals: [], items: {} })
    render(
      <MemoryRouter>
        <MainQuestsPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: 'New ambition' })).toBeTruthy()
  })
})
