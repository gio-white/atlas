// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { HabitDayResult } from '@/lib/api'

const api = vi.hoisted(() => ({ setHabitDay: vi.fn(), clearHabitDay: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...api,
}))

import { useDayActions } from './useDayActions'

const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>
const OPEN: HabitDayResult = { day: '2026-12-23', status: 'open', reason: null, value: null }

/** A promise settled by hand, so a test decides which write finishes first. */
function deferred() {
  let resolve = () => {}
  let reject = (_: unknown) => {}
  const promise = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

afterEach(() => vi.clearAllMocks())

describe('useDayActions', () => {
  it('keeps every quick tick shown until the last one is saved', async () => {
    const writes = { read: deferred(), run: deferred() }
    api.setHabitDay.mockImplementation((slug: 'read' | 'run') => writes[slug].promise)
    const { result } = renderHook(() => useDayActions(async () => {}), { wrapper })
    const shown = (slug: string) => result.current.shown(slug, OPEN).status

    act(() => result.current.toggle('read', OPEN))
    act(() => result.current.toggle('run', OPEN))
    expect([shown('read'), shown('run')]).toEqual(['done', 'done'])

    await act(async () => writes.read.resolve())
    expect([shown('read'), shown('run')]).toEqual(['done', 'done'])

    // Settled: from here the server's own answer shows.
    await act(async () => writes.run.resolve())
    expect([shown('read'), shown('run')]).toEqual(['open', 'open'])
  })

  it('takes back only the tick that failed', async () => {
    const writes = { read: deferred(), run: deferred() }
    api.setHabitDay.mockImplementation((slug: 'read' | 'run') => writes[slug].promise)
    const { result } = renderHook(() => useDayActions(async () => {}), { wrapper })
    act(() => result.current.toggle('read', OPEN))
    act(() => result.current.toggle('run', OPEN))
    await act(async () => writes.read.reject(new Error('offline')))
    expect(result.current.shown('read', OPEN).status).toBe('open')
    expect(result.current.shown('run', OPEN).status).toBe('done')
    expect(result.current.error).toBe('Couldn’t save that. Try again.')
  })

  it('leaves a stroke still being drawn alone when an earlier save settles', async () => {
    const write = deferred()
    api.setHabitDay.mockReturnValue(write.promise)
    const { result } = renderHook(() => useDayActions(async () => {}), { wrapper })
    act(() => result.current.toggle('read', OPEN))
    act(() => result.current.previewPaint('run', OPEN, 'tick', OPEN.day))
    await act(async () => write.resolve())
    expect(result.current.shown('run', OPEN).status).toBe('done')
  })
})
