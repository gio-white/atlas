import { describe, expect, it } from 'vitest'

import { normalizeDisplayName } from './profile'

describe('profile', () => {
  it('falls back to Alex when the name is blank', () => {
    expect(normalizeDisplayName('')).toBe('Alex')
    expect(normalizeDisplayName('  ')).toBe('Alex')
    expect(normalizeDisplayName(' Sam ')).toBe('Sam')
  })
})
