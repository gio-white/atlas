// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import { Header } from './Header'

afterEach(cleanup)

function renderHeader(path: string, section: 'quests' | 'stats' | null, inboxCount = 3) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Header
        over="page"
        section={section}
        asOf="2026-12-21"
        onDateChange={() => undefined}
        search=""
        inboxCount={inboxCount}
        onTask={() => undefined}
        onEntry={() => undefined}
      />
    </MemoryRouter>,
  )
}

describe('Header', () => {
  it("shows the section's title and tabs, with the Inbox count on a bead", () => {
    renderHeader('/quests/side-quests', 'quests')
    expect(screen.getByRole('heading', { level: 1, name: 'Quests' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Quests' })
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Side quests')
    expect(tabs.querySelector('.bead')).toHaveTextContent('3')
    expect(tabs.querySelectorAll('.glass-divider')).toHaveLength(1)
  })

  it('has no title or tabs on a page outside a section', () => {
    renderHeader('/library', null)
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Focus' })).toBeInTheDocument()
  })
})
