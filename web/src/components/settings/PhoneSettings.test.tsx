// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as api from '@/lib/api'
import { PhoneSettings } from './PhoneSettings'

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  getPhone: vi.fn(),
  createPhoneKey: vi.fn(),
  deletePhoneKey: vi.fn(async () => {}),
  deleteOtherData: vi.fn(async () => {}),
  sendHealthHistory: vi.fn(),
}))

const EMPTY: api.PhoneStatus = {
  keys: [],
  last_delivery: null,
  nights: 0,
  screen_days: 0,
  workouts: 0,
  figures: [],
  other_nights: 0,
  other_screen_sessions: 0,
}
const KEY = { id: 1, name: 'iPhone key 1', created_at: '2026-12-24T00:00:00Z', last_used_at: null }

beforeEach(() => {
  vi.mocked(api.getPhone).mockResolvedValue(EMPTY)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('PhoneSettings', () => {
  it('shows a new key once, and removes one only after asking', async () => {
    vi.mocked(api.createPhoneKey).mockResolvedValue({ id: 1, name: KEY.name, key: 'atlas_secret' })
    render(<PhoneSettings />)
    expect(await screen.findByText(/only works on this computer/)).toBeInTheDocument()
    vi.mocked(api.getPhone).mockResolvedValue({ ...EMPTY, keys: [KEY] })
    fireEvent.click(screen.getByRole('button', { name: 'New key' }))
    expect(await screen.findByText('Bearer atlas_secret')).toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(api.deletePhoneKey).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(api.deletePhoneKey).toHaveBeenCalledWith(1))
    await waitFor(() => expect(screen.queryByText('Bearer atlas_secret')).not.toBeInTheDocument())
  })

  it('says what arrived and what could not be read', async () => {
    vi.mocked(api.getPhone).mockResolvedValue({
      ...EMPTY,
      nights: 2,
      last_delivery: {
        received_at: new Date().toISOString(),
        sender: 'Shortcut',
        counts: { nights: 1 },
        problems: ["sleep 1: unknown sleep stage 'Principale'"],
      },
    })
    render(<PhoneSettings />)
    expect(await screen.findByText('Last delivery just now')).toBeInTheDocument()
    expect(screen.getByText('From Shortcut: 1 night')).toBeInTheDocument()
    expect(screen.getByText(/Principale/)).toBeInTheDocument()
    expect(screen.getByText('2 nights')).toBeInTheDocument()
  })

  it('previews a Health file before adding it', async () => {
    const history = { first_day: '2024-03-01', last_day: '2026-12-22', skipped: 0 }
    vi.mocked(api.sendHealthHistory).mockImplementation(async (_file, saved) => ({
      ...history,
      saved,
      counts: { nights: 900 },
    }))
    render(<PhoneSettings />)
    const file = new File(['zip'], 'export.zip')
    fireEvent.change(await screen.findByLabelText('Health file'), { target: { files: [file] } })
    expect(await screen.findByText(/Found 900 nights to add/)).toBeInTheDocument()
    expect(api.sendHealthHistory).toHaveBeenCalledWith(file, false)
    fireEvent.click(screen.getByRole('button', { name: 'Add to Atlas' }))
    expect(await screen.findByText('Added 900 nights.')).toBeInTheDocument()
    expect(api.sendHealthHistory).toHaveBeenLastCalledWith(file, true)
  })

  it('offers to delete the sample data only when there is some', async () => {
    const { unmount } = render(<PhoneSettings />)
    await screen.findByText('Your past')
    expect(screen.queryByText('Sample data')).not.toBeInTheDocument()
    unmount()
    vi.mocked(api.getPhone).mockResolvedValue({ ...EMPTY, other_nights: 60 })
    render(<PhoneSettings />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(api.deleteOtherData).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(api.deleteOtherData).toHaveBeenCalled())
  })
})
