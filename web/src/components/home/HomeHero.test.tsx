// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/focusImageStore', () => ({
  loadOwnImage: vi.fn(async () => null),
  saveOwnImage: vi.fn(async () => undefined),
  clearOwnImage: vi.fn(async () => undefined),
  prepareImage: vi.fn(async (file: Blob) => file),
}))

import { FOCUS_MODE_STORAGE_KEY } from '@/lib/focus'
import { HERO_BACKGROUND_STORAGE_KEY, openHomeStyle } from '@/lib/homeHero'
import { SPHERE_STORAGE_KEY } from '@/lib/homeSphere'
import { todayIso } from '@/lib/utils'
import { VOICE_TOGGLE_EVENT } from '@/lib/voiceSignal'

import { HomeHero } from './HomeHero'

function renderHero() {
  return render(
    <MemoryRouter initialEntries={['/?on=2026-12-01']}>
      <HomeHero
        displayName="Giorgio"
        greeting="evening"
        asOf={todayIso()}
        onAsOfChange={() => {}}
      />
    </MemoryRouter>,
  )
}

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('HomeHero', () => {
  it('greets you over the time, the date, and the line of the day', () => {
    renderHero()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Good evening, Giorgio')
    expect(document.querySelector('time')).not.toBeNull()
  })

  it('lays the hero out as glass panes: time, month, and the orb with its player', () => {
    renderHero()
    expect(screen.getByRole('heading', { level: 1 }).closest('.hero-pane')).not.toBeNull()
    expect(screen.getByRole('figure', { name: /\d{4}/ })).toHaveClass('hero-pane')
    expect(screen.getByRole('button', { name: 'Play White noise' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sound: White noise' })).toBeInTheDocument()
    // Pressing the orb starts the header's Speak; it has no voice switch of its own.
    expect(screen.getByRole('button', { name: 'Talk to Atlas' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Voice' })).toBeNull()
    cleanup()
    window.localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify({ on: false }))
    renderHero()
    expect(screen.queryByRole('button', { name: 'Play White noise' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Talk to Atlas' })).toBeNull()
  })

  it('starts Speak when you press the orb', () => {
    const heard = vi.fn()
    window.addEventListener(VOICE_TOGGLE_EVENT, heard)
    renderHero()
    fireEvent.click(screen.getByRole('button', { name: 'Talk to Atlas' }))
    expect(heard).toHaveBeenCalledTimes(1)
    window.removeEventListener(VOICE_TOGGLE_EVENT, heard)
  })

  it('shows Home as of a day you press in the month, and today as today', () => {
    const onAsOfChange = vi.fn()
    render(
      <MemoryRouter>
        <HomeHero
          displayName="Giorgio"
          greeting="evening"
          asOf={todayIso()}
          onAsOfChange={onAsOfChange}
        />
      </MemoryRouter>,
    )
    const month = screen.getByRole('figure', { name: /\d{4}/ })
    const today = within(month).getByRole('button', { pressed: true })
    expect(today).toHaveAttribute('aria-current', 'date')
    fireEvent.click(today)
    expect(onAsOfChange).toHaveBeenLastCalledWith('')
    const other = within(month)
      .getAllByRole('button', { pressed: false })
      .find((button) => button !== today)
    if (other === undefined) throw new Error('no other day')
    fireEvent.click(other)
    expect(onAsOfChange.mock.lastCall?.[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('shows the date under the clock as the As of picker', () => {
    renderHero()
    expect(screen.getByRole('button', { name: /View another date/ })).toBeInTheDocument()
  })

  it('opens each focus tool from its tile on one glass rail, marking the one used last', () => {
    window.localStorage.setItem(FOCUS_MODE_STORAGE_KEY, 'music')
    renderHero()
    const tools = screen.getByRole('navigation', { name: 'Focus tools' })
    const links = within(tools).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Clock', 'Timer', 'Music', 'Image'])
    expect(within(tools).getByRole('link', { name: 'Timer' })).toHaveAttribute(
      'href',
      '/focus?mode=timer',
    )
    const music = within(tools).getByRole('link', { name: 'Music' })
    expect(tools).toHaveClass('glass')
    expect(music.querySelector('svg')).toHaveClass('text-accent')
    expect(within(tools).getByRole('link', { name: 'Clock' }).querySelector('svg')).not.toHaveClass(
      'text-accent',
    )
  })

  it('lets you pick the background from the header Style button, and remembers it', () => {
    renderHero()
    act(() => openHomeStyle())
    const dialog = screen.getByRole('dialog', { name: 'Home background' })
    expect(within(dialog).getByRole('button', { name: 'Dusk' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(dialog).queryByRole('button', { name: 'Yours' })).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Plain' }))
    expect(within(dialog).getByRole('button', { name: 'Plain' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(window.localStorage.getItem(HERO_BACKGROUND_STORAGE_KEY)).toBe('plain')
    expect(within(dialog).getByText('Use your own photo')).toBeInTheDocument()
  })
})

describe('HomeHero when scrolled down', () => {
  it('shows the compact clock once the time scrolls off; the focus tools never move', () => {
    let report: (entries: Partial<IntersectionObserverEntry>[]) => void = () => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          report = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    renderHero()
    expect(screen.queryByRole('navigation', { name: 'Quick focus tools' })).toBeNull()
    act(() =>
      report([{ isIntersecting: false, boundingClientRect: { bottom: -10 } as DOMRectReadOnly }]),
    )
    const tools = screen.getByRole('navigation', { name: 'Focus tools' })
    expect(within(tools).getAllByRole('link')).toHaveLength(4)
    expect(screen.getByRole('navigation', { name: 'Quick focus tools' })).toBeInTheDocument()
    act(() =>
      report([{ isIntersecting: true, boundingClientRect: { bottom: 300 } as DOMRectReadOnly }]),
    )
    expect(screen.queryByRole('navigation', { name: 'Quick focus tools' })).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Focus tools' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
