import { afterEach, describe, expect, it, vi } from 'vitest'

import { earlyHome, getHome } from './api'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const early = (path: string, answer: Promise<Response>) =>
  vi.stubGlobal('atlasEarlyHome', { path, answer })

afterEach(() => vi.unstubAllGlobals())

describe('getHome', () => {
  it('uses the read the page started for that day, once', async () => {
    const fetched = vi.fn(async () => json({ from: 'fetch' }))
    vi.stubGlobal('fetch', fetched)
    early('/views/home?as_of=2026-12-24', Promise.resolve(json({ from: 'page' })))
    expect(await getHome('2026-12-24')).toEqual({ from: 'page' })
    expect(fetched).not.toHaveBeenCalled()
    expect(await getHome('2026-12-24')).toEqual({ from: 'fetch' })
  })

  it('asks again when that read was for another day or failed', async () => {
    vi.stubGlobal('fetch', async () => json({ from: 'fetch' }))
    early('/views/home?as_of=2026-12-23', Promise.resolve(json({ from: 'page' })))
    expect(await getHome('2026-12-24')).toEqual({ from: 'fetch' })
    early('/views/home?as_of=2026-12-24', Promise.resolve(json({}, 500)))
    expect(await getHome('2026-12-24')).toEqual({ from: 'fetch' })
    early('/views/home?as_of=2026-12-24', Promise.reject(new Error('offline')))
    expect(await getHome('2026-12-24')).toEqual({ from: 'fetch' })
  })

  it('lets the first drawing look at that read without using it up', async () => {
    const fetched = vi.fn(async () => json({ from: 'fetch' }))
    vi.stubGlobal('fetch', fetched)
    expect(await earlyHome('2026-12-24')).toBeNull()
    early('/views/home?as_of=2026-12-24', Promise.resolve(json({ from: 'page' })))
    expect(await earlyHome('2026-12-24')).toEqual({ from: 'page' })
    expect(await getHome('2026-12-24')).toEqual({ from: 'page' })
    expect(fetched).not.toHaveBeenCalled()
  })
})
