// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LibraryTitle } from '@/lib/api'

const api = vi.hoisted(() => ({
  listLibraryTitles: vi.fn(),
  listLibraryTopics: vi.fn(),
  updateLibraryTitle: vi.fn(),
  lookupLibraryLink: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { LibraryCategoryPage } from './LibraryCategoryPage'
import { LibraryPage } from './LibraryPage'

function title(over: Partial<LibraryTitle> & Pick<LibraryTitle, 'slug' | 'name'>): LibraryTitle {
  return {
    kind: 'series',
    creator: null,
    recommended_by: null,
    status: 'queued',
    started_on: null,
    finished_on: null,
    progress: null,
    note: null,
    rating: null,
    link: null,
    topics: [],
    image: null,
    created_at: '2026-08-01T12:00:00+00:00',
    ...over,
  }
}

const OFFICE = title({
  slug: 'the-office',
  name: 'The Office',
  status: 'in_progress',
  progress: 'S3E4',
  note: 'Watch with Sam',
})
const DUNE = title({ slug: 'dune', name: 'Dune', kind: 'film' })

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/library/:category" element={<LibraryCategoryPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  api.listLibraryTitles.mockResolvedValue([OFFICE, DUNE])
  api.listLibraryTopics.mockResolvedValue([])
  api.updateLibraryTitle.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Library', () => {
  it('opens a title on its details, and the form only behind Edit', async () => {
    open('/library')
    fireEvent.click(await screen.findByRole('button', { name: /The Office/ }))
    const details = screen.getByRole('dialog', { name: 'The Office' })
    expect(within(details).getByText('Watch with Sam')).toBeVisible()
    fireEvent.click(within(details).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit title' })).toBeVisible()
  })

  it('shows a new status at once and saves only that', async () => {
    api.updateLibraryTitle.mockReturnValue(new Promise(() => undefined))
    open('/library')
    fireEvent.click(await screen.findByRole('button', { name: /The Office/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true')
    expect(api.updateLibraryTitle).toHaveBeenCalledWith('the-office', { status: 'done' })
  })

  it('puts back what is saved when a change fails, and says so', async () => {
    api.updateLibraryTitle.mockRejectedValue(new Error('offline'))
    open('/library')
    fireEvent.click(await screen.findByRole('button', { name: /The Office/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save that change.')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'In progress' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
  })

  it('saves the bookmark on Enter, and nothing when it did not change', async () => {
    api.updateLibraryTitle.mockResolvedValue({ ...OFFICE, progress: 'S3E5' })
    open('/library')
    fireEvent.click(await screen.findByRole('button', { name: /The Office/ }))
    const bookmark = screen.getByLabelText('Bookmark')
    fireEvent.blur(bookmark)
    expect(api.updateLibraryTitle).not.toHaveBeenCalled()
    fireEvent.change(bookmark, { target: { value: 'S3E5' } })
    fireEvent.submit(bookmark)
    expect(api.updateLibraryTitle).toHaveBeenCalledWith('the-office', { progress: 'S3E5' })
    await waitFor(() => expect(bookmark).toHaveValue('S3E5'))
  })

  it('shows a category as covers first and remembers the list', async () => {
    open('/library/videos')
    await screen.findByRole('button', { name: /Dune/ })
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'List' }))
    expect(screen.getByRole('table')).toBeVisible()
    cleanup()
    open('/library/videos')
    expect(await screen.findByRole('table')).toBeVisible()
  })

  it('filters by the status in the address', async () => {
    open('/library/all?status=queued')
    expect(await screen.findByRole('button', { name: /Dune/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /The Office/ })).toBeNull()
  })
})
