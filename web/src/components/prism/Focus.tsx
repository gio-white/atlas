import '@/components/prism/figure.css'
import '@/components/prism/prism.css'
import type { AreaFocus } from '@/lib/api'

const SIZE = 80
/** An area at 0 still shows as a point near the middle. */
const LEAST = 0.06

/** A season's focus as a small figure without words. `order` holds the areas' slugs as the figure on
 * Balance has them, so the shapes can be compared. */
export function FocusShape({ focus, order }: { focus: AreaFocus[]; order: string[] }) {
  const sorted = [...focus].sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area))
  const at = (index: number, share: number) => {
    const angle = (index / sorted.length) * Math.PI * 2 - Math.PI / 2
    const out = 34 * share
    return `${(40 + Math.cos(angle) * out).toFixed(1)},${(42 + Math.sin(angle) * out).toFixed(1)}`
  }
  const ring = (share: number) => sorted.map((_, index) => at(index, share)).join(' ')
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="focus-shape" aria-hidden="true">
      <polygon points={ring(1)} className="prism-ring" data-edge />
      <polygon points={ring(0.5)} className="prism-ring" />
      <polygon
        points={sorted.map((one, index) => at(index, Math.max(LEAST, one.focus / 5))).join(' ')}
        className="focus-fill"
      />
    </svg>
  )
}

/** How the focus is split: the main areas in your colour, the rest quiet, each named under it. */
export function FocusSplit({ focus }: { focus: AreaFocus[] }) {
  const sorted = focus.filter((one) => one.focus > 0).sort((a, b) => b.focus - a.focus)
  return (
    <div className="focus-split">
      <div aria-hidden>
        {sorted.map((one) => (
          <i key={one.area} data-main={one.main || undefined} style={{ flexGrow: one.focus }} />
        ))}
      </div>
      <ul>
        {sorted.map((one) => (
          <li key={one.area} data-main={one.main || undefined}>
            {one.name} <b>{Math.round(one.share * 100)}%</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
