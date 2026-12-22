// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import css from '../index.css?raw'
import { BRAND_STORAGE_KEY, BRANDS, brandTones, DEFAULT_BRAND, readBrand, setBrand } from './brand'

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('style')
})

describe('brand colour', () => {
  it('is Peach until you choose another, and falls back to it for an unknown colour', () => {
    expect(readBrand()).toBe(DEFAULT_BRAND)
    localStorage.setItem(BRAND_STORAGE_KEY, 'red; background: url(x)')
    expect(readBrand()).toBe(DEFAULT_BRAND)
  })

  it('keeps the choice and recolours the page at once', () => {
    setBrand('teal')
    expect(readBrand()).toBe('teal')
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('#1ea99a')
  })

  it('gives the orb the same colour', () => {
    expect(brandTones('peach').audio[1]).toBe('#e87a3e')
    expect(brandTones('rose').audio[1]).toBe('#e0637c')
  })

  it('starts from the same default as the stylesheet', () => {
    expect(css).toContain(`--brand: ${BRANDS[0].colour};`)
  })
})
