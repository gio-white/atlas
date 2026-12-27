// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'

import { ToolsPage } from './ToolsPage'

afterEach(cleanup)

it('opens the focus space in each of its tools', () => {
  render(
    <MemoryRouter initialEntries={['/tools']}>
      <ToolsPage />
    </MemoryRouter>,
  )
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/focus?mode=clock',
    '/focus?mode=timer',
    '/focus?mode=music',
    '/focus?mode=image',
  ])
  expect(screen.getByRole('link', { name: /Timer/ }).textContent).toContain(
    'Focus and break rounds',
  )
})
