// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import { activeDestination, pageTitle, sectionFor } from '@/lib/nav'

import { Header } from './Header'

afterEach(cleanup)

function renderHeader(path: string, inboxCount = 3) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Header
        over="page"
        destination={activeDestination(path)}
        title={pageTitle(path)}
        section={sectionFor(path)}
        asOf="2026-12-21"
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

  it('leads back up from a page that holds its own name', () => {
    renderHeader('/quests/side-quests/4')
    const title = screen.getByRole('heading', { level: 1, name: /Side quests/ })
    expect(within(title).getByRole('link', { name: 'Side quests' })).toHaveAttribute(
      'href',
      '/quests/side-quests',
    )
  })
})
