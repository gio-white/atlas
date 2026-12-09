// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import type { StructureNode } from '@/lib/quests'

import { QuestTreeView } from './QuestTreeView'

afterEach(cleanup)

function node(
  kind: StructureNode['kind'],
  id: number,
  title: string,
  children: StructureNode[] = [],
  href = `/quests/goals/5#${kind}-${id}`,
): StructureNode {
  return { key: `${kind}-${id}`, kind, id, title, progress: 0.5, done: false, href, children }
}

const root = node(
  'ambition',
  1,
  'Grow as an engineer',
  [
    node(
      'goal',
      5,
      'Move to Copenhagen',
      [
        node('milestone', 7, 'Learn Rust', [
          node('chapter', 9, 'Async', [node('task', 11, 'Write a server')]),
        ]),
      ],
      '/quests/goals/5',
    ),
  ],
  '/quests/ambitions/1',
)

function renderTree(entry = '/quests/ambitions/1?view=tree') {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <QuestTreeView root={root} />
    </MemoryRouter>,
  )
}

describe('QuestTreeView', () => {
  it('opens goals and milestones, folds chapters, and links each node to its place', () => {
    renderTree()
    expect(screen.getByRole('button', { name: 'Fold Grow as an engineer' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Fold Learn Rust' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Async' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.getByRole('link', { name: /Learn Rust/ })).toHaveAttribute(
      'href',
      '/quests/goals/5#milestone-7',
    )
  })

  it('highlights a #kind-id node and opens the branches above it', () => {
    renderTree('/quests/ambitions/1?view=tree#task-11')
    expect(screen.getByRole('link', { current: 'location' })).toHaveTextContent('Write a server')
    expect(screen.getByRole('button', { name: 'Fold Async' })).toBeInTheDocument()
  })

  it('folds a branch and opens every branch at once', () => {
    renderTree()
    fireEvent.click(screen.getByRole('button', { name: 'Fold Move to Copenhagen' }))
    expect(screen.getByRole('button', { name: 'Open Move to Copenhagen' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open all' }))
    expect(screen.getByRole('button', { name: 'Fold Async' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fold Move to Copenhagen' })).toBeInTheDocument()
  })
})
