import { describe, expect, it } from 'vitest'

import { fitWithin } from './focusImageStore'

describe('fitWithin', () => {
  it('shrinks the longest side to the limit and keeps the shape', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2560, height: 1920 })
    expect(fitWithin(3000, 6000, 1000)).toEqual({ width: 500, height: 1000 })
  })

  it('never enlarges a small image', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })
})
