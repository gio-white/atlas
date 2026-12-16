// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import { Dock } from './Dock'

describe('Dock', () => {
  afterEach(cleanup)

  it('holds the five destinations and Settings, and marks the page you are on', () => {
    render(
      <MemoryRouter>
        <Dock active="habits" search="" inboxCount={3} />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Primary' })
    const links = nav.querySelectorAll('a')
    expect(links).toHaveLength(6)
    expect(screen.getByRole('link', { name: 'Habits' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings')
    expect(screen.getByRole('link', { name: /Quests, 3 in your Inbox/ })).toBeTruthy()
  })

  it('carries the "As of" date to every destination', () => {
    render(
      <MemoryRouter>
        <Dock active="home" search="on=2026-12-01" inboxCount={0} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Stats' }).getAttribute('href')).toBe(
      '/stats?on=2026-12-01',
    )
  })
})
