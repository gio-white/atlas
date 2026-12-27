// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { momentLabel, OfflineNote } from '@/components/shell/OfflineNote'
import { addToInbox } from '@/lib/api'
import { reachable, resetLink } from '@/lib/offline'
import { fakeCaches } from '@/test/fakeCaches'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('caches', fakeCaches())
})

afterEach(() => {
  cleanup()
  resetLink()
  vi.unstubAllGlobals()
})

it('says when the computer is away and lists what waits', async () => {
  let on = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!on) throw new TypeError('refused')
      return new Response('{}')
    }),
  )
  render(<OfflineNote />)
  await act(reachable)
  expect(screen.queryByRole('button')).toBeNull()

  on = false
  await act(() => addToInbox('Call the dentist'))
  fireEvent.click(screen.getByRole('button', { name: 'Offline · 1 to send' }))
  expect(screen.getByText('Task: Call the dentist')).toBeTruthy()

  on = true
  fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
  expect(await screen.findByText('Everything you did offline is saved.')).toBeTruthy()
  expect(screen.queryByText('Task: Call the dentist')).toBeNull()
})

it('names the day of an older answer', () => {
  const at = new Date(2026, 11, 26, 22, 10).toISOString()
  expect(momentLabel(at, '2026-12-26')).toBe('22:10')
  expect(momentLabel(at, '2026-12-27')).toBe('Sat 26 Dec, 22:10')
})
