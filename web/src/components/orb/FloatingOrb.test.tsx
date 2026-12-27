// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SPHERE_STORAGE_KEY } from '@/lib/homeSphere'
import { ORB_PLACE_KEY } from '@/lib/orbPlace'
import { railHub, railLayout, railPoint } from '@/lib/orbRail'
import { setVoicePhase, VOICE_TOGGLE_EVENT } from '@/lib/voiceSignal'

const api = vi.hoisted(() => ({
  getTodayQuests: vi.fn(async (): Promise<unknown> => ({ blocks: [], unconfirmed: [] })),
  getHabitsDay: vi.fn(async (): Promise<unknown> => ({ done: 0, total: 0 })),
}))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { FloatingOrb } from './FloatingOrb'

function Where() {
  const { pathname, search } = useLocation()
  return <output>{pathname + search}</output>
}

function renderOrb(page = '/habits') {
  return render(
    <MemoryRouter initialEntries={[page]}>
      <FloatingOrb search="" onTask={onTask} />
      <Where />
    </MemoryRouter>,
  )
}

const onTask = vi.fn()
const orb = () => screen.getByRole('button', { name: 'Atlas orb' })
const tile = (name: string) => screen.getByRole('menuitem', { name })
const press = (element: HTMLElement) => {
  fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
  fireEvent.pointerUp(element, { pointerId: 1, clientX: 10, clientY: 10 })
  fireEvent.click(element, { detail: 1 })
}

beforeEach(() => {
  window.localStorage.clear()
  onTask.mockClear()
  // jsdom lays nothing out, so the page has no width of its own.
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024)
})
afterEach(() => {
  act(() => setVoicePhase('idle'))
  cleanup()
})

describe('FloatingOrb', () => {
  it('opens its tools on the rail, and a tool’s own choices on the same rail', () => {
    renderOrb()
    press(orb())
    for (const name of ['Talk to Atlas', 'Add to the Inbox', 'Sound', 'Habits left today'])
      expect(tile(name)).toBeInTheDocument()
    fireEvent.click(tile('Sound'))
    for (const name of ['Play Rain', 'Follow an input', 'Follow a tab'])
      expect(tile(name)).toBeInTheDocument()
    fireEvent.click(tile('Back'))
    fireEvent.click(tile('Focus timer'))
    fireEvent.click(tile('25 minutes'))
    expect(screen.getByText('/focus?mode=timer&minutes=25')).toBeInTheDocument()
  })

  it('counts what waits today, and offers the session that is on under Timer', async () => {
    const start = new Date(Date.now() - 600_000).toISOString()
    const end = new Date(Date.now() + 3_000_000).toISOString()
    const session = {
      block: { id: 7, status: 'scheduled', start_at: start, end_at: end, minutes: 60 },
      task: { id: 3, title: 'Write a CLI' },
    }
    api.getTodayQuests.mockResolvedValue({ blocks: [session], unconfirmed: [{}, {}] })
    api.getHabitsDay.mockResolvedValue({ done: 2, total: 5 })
    renderOrb()
    press(orb())
    expect(
      await screen.findByRole('menuitem', { name: 'Sessions to answer, 2' }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('menuitem', { name: 'Habits left today, 3' }),
    ).toBeInTheDocument()
    fireEvent.click(tile('Focus timer'))
    fireEvent.click(tile('Write a CLI, 60 min'))
    expect(screen.getByText(/minutes=60&session=7/)).toBeInTheDocument()
  })

  it('opens the pages with a hold, and goes to the one you let go on', () => {
    vi.useFakeTimers()
    renderOrb('/?on=2026-12-01')
    const at = { x: 1024 - 20 - 28, y: 768 - 20 - 28 }
    fireEvent.pointerDown(orb(), { pointerId: 1, button: 0, clientX: at.x, clientY: at.y })
    act(() => void vi.advanceTimersByTime(400))
    const layout = railLayout(
      { x: at.x - 28, y: at.y - 28 },
      6,
      { width: 1024, height: 768 },
      false,
    )
    const quests = railPoint(layout.radius, layout.middle + layout.places[1] / layout.radius)
    const hub = railHub(layout, layout.radius)
    const over = { clientX: hub.x + quests.x, clientY: hub.y + quests.y }
    fireEvent.pointerMove(orb(), { pointerId: 1, ...over })
    expect(tile('Quests')).toHaveAttribute('data-picked', 'true')
    fireEvent.pointerUp(orb(), { pointerId: 1, button: 0, ...over })
    fireEvent.click(orb(), { detail: 1 })
    expect(screen.getByText('/quests')).toBeInTheDocument()
    vi.useRealTimers()
  })

  it('works from the keyboard: arrows along the rail, Escape one step back', () => {
    renderOrb()
    fireEvent.click(orb(), { detail: 0 })
    expect(tile('Talk to Atlas')).toHaveFocus()
    fireEvent.keyDown(tile('Talk to Atlas'), { key: 'ArrowRight' })
    expect(tile('Add to the Inbox')).toHaveFocus()
    fireEvent.click(tile('Focus timer'))
    expect(tile('25 minutes')).toHaveFocus()
    fireEvent.keyDown(tile('25 minutes'), { key: 'Escape' })
    expect(tile('Talk to Atlas')).toHaveFocus()
    fireEvent.keyDown(tile('Talk to Atlas'), { key: 'Escape' })
    expect(orb()).toHaveFocus()
    expect(orb()).toHaveAttribute('aria-expanded', 'false')
  })

  it('adds to the Inbox, and closes with a press beside it', () => {
    renderOrb()
    press(orb())
    fireEvent.click(tile('Add to the Inbox'))
    expect(onTask).toHaveBeenCalledTimes(1)
    press(orb())
    expect(orb()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.pointerUp(document.body, { button: 0, clientX: 40, clientY: 40 })
    expect(orb()).toHaveAttribute('aria-expanded', 'false')
  })

  it('starts Speak from the menu, and sends with a press while it listens', () => {
    const toggled = vi.fn()
    window.addEventListener(VOICE_TOGGLE_EVENT, toggled)
    renderOrb()
    press(orb())
    fireEvent.click(screen.getByRole('menuitem', { name: /Talk to Atlas/ }))
    expect(toggled).toHaveBeenCalledTimes(1)
    act(() => setVoicePhase('listening'))
    press(screen.getByRole('button', { name: 'Send what you said' }))
    expect(toggled).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Send what you said' })).not.toHaveAttribute(
      'aria-expanded',
    )
    window.removeEventListener(VOICE_TOGGLE_EVENT, toggled)
  })

  it('moves with a drag or Shift and an arrow, without opening the menu, and keeps its place', () => {
    renderOrb()
    fireEvent.keyDown(orb(), { key: 'ArrowUp', shiftKey: true })
    const first = window.localStorage.getItem(ORB_PLACE_KEY)
    expect(first).not.toBeNull()
    fireEvent.pointerDown(orb(), { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(orb(), { pointerId: 1, clientX: 10, clientY: -190 })
    fireEvent.pointerUp(orb(), { pointerId: 1, clientX: 10, clientY: -190 })
    fireEvent.click(orb(), { detail: 1 })
    expect(window.localStorage.getItem(ORB_PLACE_KEY)).not.toBe(first)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('hides and shows the focus tools, on Home only', () => {
    renderOrb('/')
    press(orb())
    fireEvent.click(screen.getByRole('menuitem', { name: /Hide focus tools/ }))
    expect(window.localStorage.getItem('atlas-home-tools')).toBe('hidden')
    press(orb())
    fireEvent.click(screen.getByRole('menuitem', { name: /Show focus tools/ }))
    expect(window.localStorage.getItem('atlas-home-tools')).toBe('shown')
    cleanup()
    renderOrb()
    press(orb())
    expect(screen.queryByRole('menuitem', { name: /focus tools/ })).toBeNull()
  })

  it('shows on Home alone when set to Home only, and nowhere when off', () => {
    window.localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify({ show: 'home' }))
    renderOrb()
    expect(screen.queryByRole('button', { name: 'Atlas orb' })).toBeNull()
    cleanup()
    renderOrb('/')
    expect(orb()).toBeInTheDocument()
    cleanup()
    window.localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify({ show: 'off' }))
    renderOrb('/')
    expect(screen.queryByRole('button', { name: 'Atlas orb' })).toBeNull()
  })
})
