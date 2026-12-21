// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/asOf', () => ({
  useShell: () => ({ displayName: 'Giorgio', setDisplayName: vi.fn() }),
}))

import { BRAND_STORAGE_KEY } from '@/lib/brand'
import { CLOCK_STYLE_STORAGE_KEY } from '@/lib/clockStyle'

import { AppearancePage } from './AppearancePage'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('AppearancePage', () => {
  it('chooses the clock style for every clock, Flip by default', () => {
    render(<AppearancePage />)
    const flip = screen.getByRole('button', { name: 'Flip' })
    const plain = screen.getByRole('button', { name: 'Plain' })
    expect(flip).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(plain)
    expect(plain).toHaveAttribute('aria-pressed', 'true')
    expect(flip).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem(CLOCK_STYLE_STORAGE_KEY)).toBe('plain')
  })

  it('recolours the whole app from one choice', () => {
    render(<AppearancePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }))
    expect(screen.getByRole('button', { name: 'Teal' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('#1ea99a')
    expect(localStorage.getItem(BRAND_STORAGE_KEY)).toBe('#1ea99a')
  })
})
