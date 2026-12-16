import { afterEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getMainQuests: vi.fn(async () => ({ main: true })),
  getHabitsSpan: vi.fn(async () => ({ span: 'week' })),
  listFreezes: vi.fn(async () => []),
  listHabits: vi.fn(async () => [{ slug: 'old', archived_at: '2026-12-01T00:00:00' }]),
  getPlan: vi.fn(async () => ({ plan: true })),
  getSideQuestsView: vi.fn(async () => {
    throw new Error('offline')
  }),
  getInbox: vi.fn(async () => ({ count: 2 })),
  getThisWeek: vi.fn(async () => ({ week: true })),
  getSleepView: vi.fn(async () => ({ sleep: true })),
  getScreenDashboard: vi.fn(async () => ({ screen: true })),
  getChallenges: vi.fn(async () => ({ challenges: true })),
  getChallengeCatalog: vi.fn(async () => []),
}))
vi.mock('@/lib/api', () => api)

import { preloadPageViews, viewKey } from './pageViews'
import { forgetViews, keepView, peekView } from './viewCache'

afterEach(() => forgetViews())

describe('preloadPageViews', () => {
  it('remembers each main page’s default view under the key the page reads', async () => {
    keepView(viewKey.week('2026-12-16'), { week: 'already' })
    await preloadPageViews('2026-12-16')
    expect(peekView(viewKey.quest('main-quests'))).toEqual({ main: true })
    expect(peekView(viewKey.habits('week', '2026-12-16'))).toEqual({
      view: { span: 'week' },
      freezes: [],
      archived: [{ slug: 'old', archived_at: '2026-12-01T00:00:00' }],
    })
    expect(peekView(viewKey.plan('2026-12-14'))).toEqual({ plan: true })
    expect(peekView(viewKey.sleep('week', '2026-12-16'))).toEqual({ sleep: true })
    expect(peekView(viewKey.screen('week', '2026-12-16'))).toEqual({ screen: true })
    expect(peekView(viewKey.challenges('2026-12-16'))).toEqual({
      view: { challenges: true },
      catalog: [],
    })
    // A remembered view is not read again; a failed read is left to the page.
    expect(api.getThisWeek).not.toHaveBeenCalled()
    expect(peekView(viewKey.quest('side-quests'))).toBeNull()
    expect(peekView(viewKey.quest('inbox'))).toEqual({ count: 2 })
  })
})
