// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      '/settings/appearance',
    )
    expect(screen.getByRole('link', { name: /Quests, 3 in your Inbox/ })).toBeTruthy()
  })

  it('carries the "As of" date to every destination', () => {
    render(
      <MemoryRouter>
        <Dock active="home" search="on=2026-12-01" inboxCount={0} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Stats' }).getAttribute('href')).toBe(
      '/stats/week?on=2026-12-01',
    )
  })

  it('is one tab stop, and the arrow keys move between icons', () => {
    render(
      <MemoryRouter>
        <Dock active="quests" search="" inboxCount={0} />
      </MemoryRouter>,
    )
    const quests = screen.getByRole('link', { name: 'Quests' })
    const tabbable = screen.getAllByRole('link').filter((link) => link.tabIndex === 0)
    expect(tabbable).toEqual([quests])
    quests.focus()
    fireEvent.keyDown(quests, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Habits' }))
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Settings' }))
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Home' }))
  })

  it('puts the highlight on the page you are on', () => {
    render(
      <MemoryRouter>
        <Dock active="stats" search="" inboxCount={0} />
      </MemoryRouter>,
    )
    const highlight = screen.getByTestId('dock-current')
    expect(screen.getByRole('link', { name: 'Stats' }).contains(highlight)).toBe(true)
  })
})
