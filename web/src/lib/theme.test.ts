// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { applyTheme, resolveTheme } from './theme'

afterEach(() => {
  document.documentElement.className = ''
})

describe('theme', () => {
  it('uses a stored light, dark, or HUD preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('hud', false)).toBe('hud')
  })

  it('falls back to the system preference when nothing is stored', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme('nope', false)).toBe('light')
  })

  it('marks HUD as dark too, and clears both for light', () => {
    const root = document.documentElement
    applyTheme('hud')
    expect([root.classList.contains('dark'), root.classList.contains('hud')]).toEqual([true, true])
    applyTheme('dark')
    expect([root.classList.contains('dark'), root.classList.contains('hud')]).toEqual([true, false])
    applyTheme('light')
    expect(root.className).toBe('')
  })
})
