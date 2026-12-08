// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import { SegmentedNav } from './SegmentedNav'

afterEach(cleanup)

const segments = [
  { label: 'Main quests', to: '/quests' },
  { label: 'Side quests', to: '/quests/side-quests' },
  { label: 'Inbox', to: '/quests/inbox', badge: <span>3</span> },
]

describe('SegmentedNav', () => {
  it('links every segment, marks the page you are on, and puts the thumb under it', () => {
    render(
      <MemoryRouter initialEntries={['/quests/side-quests']}>
        <SegmentedNav label="Quests" segments={segments} search="on=2026-12-01" />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Quests' })
    expect(nav).toBeInTheDocument()
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Side quests')
    expect(screen.getByRole('link', { name: 'Main quests' })).toHaveAttribute(
      'href',
      '/quests?on=2026-12-01',
    )
    expect(screen.getByRole('link', { name: /Inbox/ })).toHaveTextContent('Inbox3')
    expect(screen.getByRole('navigation')).toBeInTheDocument()
    expect(screen.getByTestId('segment-thumb')).toBeInTheDocument()
  })
})
