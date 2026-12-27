import { describe, expect, it } from 'vitest'

import css from '../index.css?raw'

/** What the first rule whose selector is exactly `selector` says. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('stylesheet', () => {
  it("never fades the dock's slide, which would stop its glass from blurring the page", () => {
    expect(rule('.dock-slide')).toMatch(/will-change: translate;/)
    expect(rule('.dock-slide')).toMatch(/opacity 0s/)
    expect(rule('.dock-slide[data-shown="false"]')).toMatch(/opacity 0s/)
  })

  it('takes the orb out of sight with the dock, though its holder has no height', () => {
    expect(rule('.dock-slide.dock-slide-orb[data-shown="false"]')).toMatch(
      /translate: 0 calc\(6\.5rem/,
    )
  })

  it('writes every field at 16px on a touch screen, so an iPhone does not zoom into it', () => {
    expect(css).toMatch(
      /@media \(hover: none\) \{\s*input,\s*select,\s*textarea,\s*\.date-field-text \{\s*font-size: 16px;/,
    )
  })
})
