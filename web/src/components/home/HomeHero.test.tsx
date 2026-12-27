// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/focusImageStore', () => ({
  loadOwnImage: vi.fn(async () => null),
  saveOwnImage: vi.fn(async () => undefined),
  clearOwnImage: vi.fn(async () => undefined),
  prepareImage: vi.fn(async (file: Blob) => file),
}))

import { longDateLabel } from '@/lib/dates'
import { HERO_BACKGROUND_STORAGE_KEY, openHomeStyle, quoteOfTheDay } from '@/lib/homeHero'
import { todayIso } from '@/lib/utils'

import { HomeHero } from './HomeHero'

function renderHero(status?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/?on=2026-12-01']}>
      <HomeHero
        sessions={[]}
        night={null}
        asOf={todayIso()}
        onAsOfChange={() => {}}
        onOpenCalendar={() => {}}
        status={status}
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

  it('puts the month first and the status last on a wide screen, your day first elsewhere', () => {
    const order = () => {
      const day = screen.getByRole('region', { name: 'Your day' })
      return [...(day.parentElement?.children ?? [])].map(
        (pane) => pane.getAttribute('aria-label') ?? pane.textContent,
      )
    }
    renderHero(<p>Sleep</p>)
    expect(order()).toEqual([expect.stringMatching(/\d{4}/), 'Your day', 'Sleep'])
    cleanup()
    renderHero()
    expect(order()).toEqual(['Your day', expect.stringMatching(/\d{4}/)])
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
