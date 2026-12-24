import { describe, expect, it } from 'vitest'

import { rowsReady } from './HomePage'

describe('rowsReady', () => {
  it('shows a row only once the rows above it can show', () => {
    expect(rowsReady(null)).toBe(0)
    const first = { today: null, sleep: null, screen: null, screenDays: null, habits: null }
    expect(rowsReady({ quests: null, challenges: null })).toBe(0)
    expect(rowsReady(first)).toBe(1)
    expect(rowsReady({ ...first, quests: null })).toBe(1)
    expect(rowsReady({ ...first, week: null, challenges: null })).toBe(3)
    expect(rowsReady({ ...first, week: null, challenges: null, quests: null })).toBe(4)
  })
})
