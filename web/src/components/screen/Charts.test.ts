import { describe, expect, it } from 'vitest'

import { minuteTicks } from './Charts'

describe('minuteTicks', () => {
  it('picks a readable step that covers the tallest bar', () => {
    expect(minuteTicks(50)).toEqual([0, 15, 30, 45, 60])
    expect(minuteTicks(200)).toEqual([0, 60, 120, 180, 240])
    expect(minuteTicks(1)).toEqual([0, 15])
  })
})
