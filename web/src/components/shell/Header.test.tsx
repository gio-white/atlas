// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activeDestination, pageTitle, sectionFor } from '@/lib/nav'
import { todayIso } from '@/lib/utils'
import { onPhone } from '@/test/phone'

import { Header } from './Header'

afterEach(cleanup)

function renderHeader(path: string, inboxCount = 3, asOf = '2026-12-21') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Header
        over="page"
        destination={activeDestination(path)}
        title={pageTitle(path)}
        section={sectionFor(path)}
        asOf={asOf}
        onDateChange={() => undefined}
        onOpenCalendar={() => undefined}
        search=""
        pageActions={[]}
        inboxCount={inboxCount}
        onTask={() => undefined}
        onEntry={() => undefined}
      />
    </MemoryRouter>,
  )
}

describe('Header', () => {
  it("shows the section's title and tabs, with the Inbox count on a bead", () => {
    renderHeader('/quests/side-quests')
    expect(screen.getByRole('heading', { level: 1, name: 'Quests' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Quests' })
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Side quests')
    expect(tabs.querySelector('.bead')).toHaveTextContent('3')
    expect(tabs.querySelectorAll('.glass-divider')).toHaveLength(1)
  })

  it('titles a page outside a section, with no tabs', () => {
    renderHeader('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Focus' })).toBeInTheDocument()
  })

  it('shows the page above a detail page as a link before its title', () => {
    renderHeader('/library/all')
    expect(screen.getByRole('heading', { level: 1, name: 'Everything' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute('href', '/library')
  })

  it('keeps the tabs on a page opened from one, beside the page’s own name', () => {
    renderHeader('/prism/season')
    expect(screen.getByRole('heading', { level: 1, name: 'Season' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Prism' }))
    const overview = tabs.getByRole('link', { name: 'Overview' })
    // Lit, but not the page you are on.
    expect(overview).toHaveClass('text-[var(--pill-ink)]')
    expect(overview).not.toHaveAttribute('aria-current')
    expect(tabs.getByRole('link', { name: 'Sleep' })).not.toHaveClass('text-[var(--pill-ink)]')
  })

  it('leads back up from a page that holds its own name', () => {
    renderHeader('/quests/side-quests/4')
    const title = screen.getByRole('heading', { level: 1, name: /Side quests/ })
    expect(within(title).getByRole('link', { name: 'Side quests' })).toHaveAttribute(
      'href',
      '/quests/side-quests',
    )
  })
})

describe('Header on a phone', () => {
  beforeEach(onPhone)
  afterEach(() => vi.unstubAllGlobals())

  it('is one row: the tabs by their short names, and Add', () => {
    renderHeader('/quests/side-quests', 3, todayIso())
    const tabs = screen.getByRole('navigation', { name: 'Quests' })
    expect(within(tabs).getAllByRole('link')).toHaveLength(4)
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent(/^Side$/)
    expect(tabs.querySelector('.bead')).toHaveTextContent('3')
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    // The rest is in the orb's menu and on Tools.
    expect(screen.queryByRole('link', { name: 'Focus' })).not.toBeInTheDocument()
  })

  it('says which day it shows instead, when that is not today', () => {
    renderHeader('/quests/side-quests', 3, '2020-01-03')
    expect(screen.getByRole('button', { name: 'Back to today' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})
