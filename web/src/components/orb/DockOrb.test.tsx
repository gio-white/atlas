// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Star } from 'lucide-react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fixedSpans, levelSpans, type Span, wheelCentre, wheelSize } from '@/lib/orbWheel'
import { setVoicePhase, VOICE_TOGGLE_EVENT } from '@/lib/voiceSignal'

const api = vi.hoisted(() => ({
  getTodayQuests: vi.fn(async (): Promise<unknown> => ({ blocks: [], unconfirmed: [] })),
  getHabitsDay: vi.fn(async (): Promise<unknown> => ({ done: 0, total: 0 })),
}))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { DockOrb } from './DockOrb'

const VIEW = { width: 1024, height: 768 }
const size = wheelSize(VIEW)
const middle = wheelCentre(VIEW, size)

function Where() {
  const { pathname, search } = useLocation()
  return <output>{pathname + search}</output>
}

const onTask = vi.fn()
const onPage = vi.fn()
const toggled = vi.fn()

function renderOrb(page = '/habits', answers = 0) {
  return render(
    <MemoryRouter initialEntries={[page]}>
      <DockOrb
        search="on=2026-12-01"
        inboxCount={3}
        answers={answers}
        adds={{
          pageActions: [{ label: 'Habit', icon: Star, onSelect: onPage }],
          onTask,
          onEntry: () => {},
        }}
        shown
        onOpenChange={() => {}}
        onFocus={() => {}}
        onBlur={() => {}}
      />
      <Where />
    </MemoryRouter>,
  )
}

const orb = () => screen.getByRole('button', { name: /Speak to Atlas|^Back from|Send what/ })
const slice = (name: string) => screen.getByRole('menuitem', { name })
const has = (name: string) => screen.queryByRole('menuitem', { name }) !== null
/** The middle of a slice, near its far edge. */
const spot = ([from, to]: Span) => ({
  clientX: middle.x + Math.cos((from + to) / 2) * (size.outer - 4),
  clientY: middle.y + Math.sin((from + to) / 2) * (size.outer - 4),
})
const start = { pointerId: 1, button: 0, clientX: 512, clientY: 720 }
const press = (at: { clientX: number; clientY: number }) => {
  const shade = screen.getByTestId('orb-shade')
  fireEvent.pointerDown(shade, { button: 0, ...at })
  fireEvent.pointerUp(shade, { button: 0, ...at })
}
const open = () => fireEvent.contextMenu(orb())

beforeEach(() => {
  window.localStorage.clear()
  window.addEventListener(VOICE_TOGGLE_EVENT, toggled)
  // jsdom lays nothing out, so the page has no width of its own.
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(VIEW.width)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(VIEW.width / 2)
})
afterEach(() => {
  window.removeEventListener(VOICE_TOGGLE_EVENT, toggled)
  act(() => setVoicePhase('idle'))
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('DockOrb', () => {
  it('speaks with a press, and sends with a press while it listens', () => {
    renderOrb()
    fireEvent.pointerDown(orb(), start)
    fireEvent.pointerUp(orb(), start)
    fireEvent.click(orb(), { detail: 1 })
    expect(toggled).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
    act(() => setVoicePhase('listening'))
    fireEvent.click(screen.getByRole('button', { name: 'Send what you said' }), { detail: 0 })
    expect(toggled).toHaveBeenCalledTimes(2)
  })

  it('opens dragged up, and goes inside the area you let go on', () => {
    renderOrb()
    fireEvent.pointerDown(orb(), start)
    fireEvent.pointerMove(orb(), { ...start, clientY: 720 - size.lift - 1 })
    // Close lies on the way up; it does not count before another slice.
    fireEvent.pointerMove(orb(), { ...start, ...spot(fixedSpans(false).close) })
    expect(slice('Close')).not.toHaveAttribute('data-hot')
    const quests = { ...start, ...spot(levelSpans(8)[0]) }
    fireEvent.pointerMove(orb(), quests)
    expect(slice('Quests, 3')).toHaveAttribute('data-hot', 'true')
    fireEvent.pointerUp(orb(), quests)
    expect(slice('Side quests')).toBeInTheDocument()
    expect(slice('Inbox, 3')).toBeInTheDocument()
    expect(toggled).not.toHaveBeenCalled()
  })

  it('goes back into the dock when let go before that', () => {
    renderOrb()
    fireEvent.pointerDown(orb(), start)
    fireEvent.pointerMove(orb(), { ...start, clientY: 690 })
    fireEvent.pointerUp(orb(), { ...start, clientY: 690 })
    expect(orb()).toHaveAccessibleName('Speak to Atlas')
    expect(toggled).not.toHaveBeenCalled()
  })

  it('opens with a hold, and a press anywhere on a section goes to its page', () => {
    vi.useFakeTimers()
    renderOrb()
    fireEvent.pointerDown(orb(), start)
    act(() => void vi.advanceTimersByTime(500))
    fireEvent.pointerUp(orb(), start)
    press(spot(levelSpans(8)[2]))
    press(spot(levelSpans(5)[2]))
    expect(screen.getByText('/prism/sleep?on=2026-12-01')).toBeInTheDocument()
  })

  it('has Close on every level and Back once there is a level above', () => {
    renderOrb()
    open()
    expect(has('Back')).toBe(false)
    press(spot(levelSpans(8)[1]))
    expect(slice('Challenges')).toBeInTheDocument()
    press(spot(fixedSpans(true).back))
    expect(slice('Settings')).toBeInTheDocument()
    expect(has('Back')).toBe(false)
    expect(orb()).toHaveAccessibleName('Speak to Atlas')
    fireEvent.click(slice('Close'))
    expect(screen.getByTestId('orb-shade')).toHaveClass('pointer-events-none')
  })

  it('works from the keyboard: Arrow up opens, arrows move, Escape goes one step back', () => {
    renderOrb()
    orb().focus()
    fireEvent.keyDown(orb(), { key: 'ArrowUp' })
    expect(slice('Quests, 3')).toHaveFocus()
    fireEvent.keyDown(slice('Quests, 3'), { key: 'ArrowRight' })
    expect(slice('Habits')).toHaveFocus()
    fireEvent.keyDown(slice('Habits'), { key: 'ArrowLeft' })
    fireEvent.keyDown(slice('Quests, 3'), { key: 'ArrowLeft' })
    expect(slice('Close')).toHaveFocus()
    fireEvent.click(slice('Habits'))
    expect(slice('Habits')).toHaveFocus()
    expect(orb()).toHaveAccessibleName('Back from Habits')
    fireEvent.keyDown(slice('Challenges'), { key: 'Escape' })
    expect(slice('Quests, 3')).toHaveFocus()
    fireEvent.keyDown(slice('Quests, 3'), { key: 'Escape' })
    expect(orb()).toHaveFocus()
  })

  it('counts what waits today, and offers the session that is on under Timer', async () => {
    const block = {
      id: 7,
      status: 'scheduled',
      start_at: new Date(Date.now() - 600_000).toISOString(),
      end_at: new Date(Date.now() + 3_000_000).toISOString(),
      minutes: 60,
    }
    api.getTodayQuests.mockResolvedValue({
      blocks: [{ block, task: { id: 3, title: 'Write a CLI' } }],
    })
    api.getHabitsDay.mockResolvedValue({ done: 2, total: 5 })
    renderOrb('/habits', 2)
    open()
    expect(await screen.findByRole('menuitem', { name: 'Habits, 3' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Quests, 5' }))
    expect(slice('Sessions to answer, 2')).toBeInTheDocument()
    fireEvent.click(slice('Back'))
    fireEvent.click(slice('Tools'))
    fireEvent.click(slice('Timer'))
    expect(slice('25 minutes')).toBeInTheDocument()
    fireEvent.click(slice('Write a CLI, 60 min'))
    expect(screen.getByText(/minutes=60&session=7/)).toBeInTheDocument()
  })

  it('adds what the page creates, then a task or an entry', () => {
    renderOrb()
    open()
    fireEvent.click(slice('Add'))
    fireEvent.click(slice('Habit'))
    expect(onPage).toHaveBeenCalledTimes(1)
    open()
    fireEvent.click(slice('Add'))
    fireEvent.click(slice('Task'))
    expect(onTask).toHaveBeenCalledTimes(1)
  })
})
