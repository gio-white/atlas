import { describe, expect, it } from 'vitest'

import { resolveTheme } from './theme'

describe('theme', () => {
  it('uses a stored light or dark preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })

  it('falls back to the system preference when nothing is stored', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme('nope', false)).toBe('light')
  })
})
