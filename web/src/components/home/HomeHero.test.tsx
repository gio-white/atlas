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

import { longDateLabel } from '@/lib/dates'
import { FOCUS_MODE_STORAGE_KEY } from '@/lib/focus'
import {
  HERO_BACKGROUND_STORAGE_KEY,
  openHomeStyle,
  quoteOfTheDay,
  setFocusTools,
} from '@/lib/homeHero'
import { todayIso } from '@/lib/utils'

import { HomeHero } from './HomeHero'

function renderHero() {
  return render(
    <MemoryRouter initialEntries={['/?on=2026-12-01']}>
      <HomeHero
        sessions={[]}
        night={null}
        asOf={todayIso()}
        onAsOfChange={() => {}}
        onOpenCalendar={() => {}}
      />
    </MemoryRouter>,
  )
}

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('HomeHero', () => {
  it('opens on one quote with its author, apart from the day and the month', () => {
    renderHero()
    const { text, author } = quoteOfTheDay(todayIso())
    const quote = screen.getByText(text)
    expect(quote.closest('figure')).toHaveTextContent(author)
    expect(quote.closest('.hero-pane')).toBeNull()
    expect(screen.queryByText(/Good (morning|afternoon|evening)/)).toBeNull()
  })

  it('lays the hero out as two glass panes: your day and the month', () => {
    renderHero()
    expect(screen.getByRole('region', { name: 'Your day' })).toHaveClass('hero-pane')
    expect(screen.getByRole('figure', { name: /\d{4}/ })).toHaveClass('hero-pane')
    expect(document.querySelector('time')).not.toBeNull()
  })

  it('opens the large calendar on a day you press in the month', () => {
    const onAsOfChange = vi.fn()
    const onOpenCalendar = vi.fn()
    render(
      <MemoryRouter>
        <HomeHero
          sessions={[]}
          night={null}
          asOf="2026-08-13"
          onAsOfChange={onAsOfChange}
          onOpenCalendar={onOpenCalendar}
        />
      </MemoryRouter>,
    )
    const month = screen.getByRole('figure', { name: /\d{4}/ })
    fireEvent.click(within(month).getByRole('button', { name: longDateLabel('2026-08-05') }))
    expect(onOpenCalendar).toHaveBeenCalledWith('2026-08-05', expect.anything())
    expect(onAsOfChange).not.toHaveBeenCalled()
  })

  it('shows the date beside the dial as the As of picker', () => {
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

  it('leaves the focus tools out once you hide them, and brings them back', () => {
    renderHero()
    act(() => setFocusTools('hidden'))
    expect(screen.queryByRole('navigation', { name: 'Focus tools' })).toBeNull()
    act(() => setFocusTools('shown'))
    expect(screen.getByRole('navigation', { name: 'Focus tools' })).toBeInTheDocument()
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
