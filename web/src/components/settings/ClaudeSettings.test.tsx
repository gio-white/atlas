// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as api from '@/lib/api'
import { ClaudeSettings } from './ClaudeSettings'

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  getClaudeChanges: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ClaudeSettings', () => {
  it('shows how to connect before anything has changed', async () => {
    vi.mocked(api.getClaudeChanges).mockResolvedValue([])
    render(<ClaudeSettings />)
    expect(screen.getByText(/^claude mcp add .*\/mcp$/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy command' })).toBeInTheDocument()
    expect(await screen.findByText(/^Nothing yet/)).toBeInTheDocument()
  })

  it('lists what Claude changed, and when', async () => {
    vi.mocked(api.getClaudeChanges).mockResolvedValue([
      { id: 2, made_at: new Date().toISOString(), words: 'Completed the task “Update my CV”' },
    ])
    render(<ClaudeSettings />)
    expect(await screen.findByText('Completed the task “Update my CV”')).toBeInTheDocument()
    expect(screen.getByText('Just now')).toBeInTheDocument()
  })

  it('says when the list could not be loaded', async () => {
    vi.mocked(api.getClaudeChanges).mockRejectedValue(new Error('no'))
    render(<ClaudeSettings />)
    expect(await screen.findByText("Couldn't load what Claude changed.")).toBeInTheDocument()
  })
})
