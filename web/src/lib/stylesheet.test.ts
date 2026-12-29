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

  it('reaches 44px round every button and link on a touch screen, unless a group says otherwise', () => {
    const area = 'inset: min(0px, (100% - var(--tap, 2.75rem)) / 2);'
    // Buttons and links, and those of glass, which use another of their two boxes.
    expect(css.split(area)).toHaveLength(3)
    const start = css.indexOf(':where(button, a, summary)')
    expect(css.slice(start - 60, start)).toContain('@media (hover: none)')
    // A card's stretched link must stay the size of its card.
    expect(css.slice(start, css.indexOf('}', start))).toContain('[class*="after:absolute"]')
  })

  it('writes every field at 16px on a touch screen, so an iPhone does not zoom into it', () => {
    expect(css).toMatch(
      /@media \(hover: none\) \{\s*input,\s*select,\s*textarea,\s*\.date-field-text \{\s*font-size: 16px;/,
    )
  })
})

describe('windows on a phone', () => {
  it('slide up from the bottom with their buttons in view, unless motion is reduced', () => {
    const window = rule('  [data-slot="dialog-content"]')
    expect(window).toMatch(/inset: auto 0 0;/)
    expect(window).toMatch(/animation: sheet-up/)
    expect(rule('  [data-slot="dialog-content"][data-state="closed"]')).toMatch(
      /animation: sheet-down/,
    )
    expect(rule('  [data-slot="dialog-actions"]')).toMatch(/position: sticky;/)
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\[data-slot="dialog-content"\],\s*\[data-slot="dialog-content"\]\[data-state="closed"\] \{\s*animation: none;/,
    )
  })
})
