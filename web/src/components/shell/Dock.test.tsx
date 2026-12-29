// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import { SPHERE_STORAGE_KEY } from '@/lib/homeSphere'

import { Dock } from './Dock'

const adds = { pageActions: [], onTask: () => {}, onEntry: () => {} }
const withoutOrb = () =>
  window.localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify({ show: 'off' }))

describe('Dock', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('holds the orb with three pages on each side, and marks the page you are on', () => {
    render(
      <MemoryRouter>
        <Dock active="habits" search="" inboxCount={0} answers={0} adds={adds} />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Primary' })
    const names = [...nav.querySelectorAll('a .sr-only')].map((name) => name.textContent)
    expect(names).toEqual(['Home', 'Quests', 'Habits', 'Prism', 'Library', 'Tools'])
    expect(screen.getByRole('link', { name: 'Habits' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Speak to Atlas' })).toBeTruthy()
  })

  it('keeps one tab stop on a page that is only in the orb’s menu', () => {
    render(
      <MemoryRouter>
        <Dock active="settings" search="" inboxCount={0} answers={0} adds={adds} />
      </MemoryRouter>,
    )
    const tabbable = screen.getAllByRole('link').filter((link) => link.tabIndex === 0)
    expect(tabbable).toEqual([screen.getByRole('link', { name: 'Home' })])
  })

  it('without the orb, holds every page and Settings', () => {
    withoutOrb()
    render(
      <MemoryRouter>
        <Dock active="habits" search="" inboxCount={3} answers={1} adds={adds} />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Primary' })
    const links = nav.querySelectorAll('a')
    expect(links).toHaveLength(7)
    expect(screen.getByRole('link', { name: 'Habits' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      '/settings/appearance',
    )
    expect(screen.getByRole('link', { name: /Quests, 4 waiting for you/ })).toBeTruthy()
  })

  it('carries the "As of" date to every destination', () => {
    render(
      <MemoryRouter>
        <Dock active="home" search="on=2026-12-01" inboxCount={0} answers={0} adds={adds} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Prism' }).getAttribute('href')).toBe(
      '/prism?on=2026-12-01',
    )
  })

  it('is one tab stop, and the arrow keys move between icons', () => {
    withoutOrb()
    render(
      <MemoryRouter>
        <Dock active="quests" search="" inboxCount={0} answers={0} adds={adds} />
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
        <Dock active="prism" search="" inboxCount={0} answers={0} adds={adds} />
      </MemoryRouter>,
    )
    const highlight = screen.getByTestId('dock-current')
    expect(screen.getByRole('link', { name: 'Prism' }).contains(highlight)).toBe(true)
  })
})
