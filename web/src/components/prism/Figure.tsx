import { type KeyboardEvent, useId } from 'react'

import '@/components/prism/figure.css'
import type { AreaScore } from '@/lib/api'
import { scoreText } from '@/lib/prism'

const WIDTH = 360
/** The names' room around the figure. */
const MARGIN = 34

/**
 * The prism: a corner per area, three to eight. The outer ring is 100, and what an area does past
 * it turns lighter, as a habit past its target does. An area without a score has no point, so the
 * shape goes past it. With `onPick` each corner is a button; without, the figure is a picture and
 * what is around it must say the scores.
 */
export function Figure({
  areas,
  picked,
  onPick,
  low = false,
}: {
  areas: Pick<AreaScore, 'slug' | 'name' | 'score'>[]
  picked?: string
  onPick?: (slug: string) => void
  /** Lower, for a card. */
  low?: boolean
}) {
  const glow = useId()
  const outside = useId()
  const height = low ? 250 : 300
  const most = Math.max(1, ...areas.map((area) => (area.score ?? 0) / 100))
  // A figure with an odd number of corners reaches higher than it reaches down.
  const middle = { x: WIDTH / 2, y: height / 2 + (areas.length % 2 === 1 ? 8 : 0) }
  // The largest corner always fits, with room for its name.
  const radius = (height / 2 - MARGIN) / Math.max(1, most * 0.94)
  const at = (index: number, share: number, extra = 0) => {
    const angle = (index / areas.length) * Math.PI * 2 - Math.PI / 2
    const [side, down] = [Math.cos(angle), Math.sin(angle)]
    const out = radius * share + extra
    return { x: middle.x + side * out, y: middle.y + down * out, side, down }
  }
  const line = (points: { x: number; y: number }[]) =>
    points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
  const ring = (share: number) => line(areas.map((_, index) => at(index, share)))
  const shape = line(
    areas.flatMap((area, index) => (area.score === null ? [] : [at(index, area.score / 100)])),
  )
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${height}`}
      className="prism-figure"
      aria-hidden={onPick === undefined}
      aria-label={onPick === undefined ? undefined : 'Your areas'}
      role={onPick === undefined ? undefined : 'group'}
    >
      <defs>
        <radialGradient
          id={glow}
          gradientUnits="userSpaceOnUse"
          cx={middle.x}
          cy={middle.y}
          r={radius}
        >
          <stop offset="0" stopColor="var(--brand-soft)" stopOpacity=".12" />
          <stop offset="1" stopColor="var(--brand)" stopOpacity=".5" />
        </radialGradient>
        <mask id={outside} maskUnits="userSpaceOnUse" x="0" y="0" width={WIDTH} height={height}>
          <rect width={WIDTH} height={height} fill="#fff" />
          <polygon points={ring(1)} fill="#000" />
        </mask>
      </defs>
      {[1, 0.75, 0.5, 0.25].map((share) => (
        <polygon
          key={share}
          points={ring(share)}
          className="prism-ring"
          data-edge={share === 1 || undefined}
        />
      ))}
      {areas.map((area, index) => {
        const end = at(index, 1)
        return (
          <line
            key={area.slug}
            x1={middle.x}
            y1={middle.y}
            x2={end.x}
            y2={end.y}
            className="prism-ring"
          />
        )
      })}
      <polygon points={shape} fill={`url(#${glow})`} className="prism-shape" />
      <polygon points={shape} className="prism-over" mask={`url(#${outside})`} />
      {areas.map((area, index) => {
        const share = (area.score ?? 0) / 100
        const dot = at(index, area.score === null ? 1 : share)
        const text = at(index, Math.max(1, share), 14)
        const anchor = Math.abs(text.side) < 0.2 ? 'middle' : text.side > 0 ? 'start' : 'end'
        const drop = text.down < -0.8 ? -4 : text.down > 0.8 ? 10 : text.down > 0.5 ? 4 : -2
        const y = text.y + drop
        const score = area.score === null ? 'no score' : scoreText(area.score)
        const pick = onPick !== undefined && {
          role: 'button',
          tabIndex: 0,
          'aria-label': `${area.name}, ${score}`,
          'aria-pressed': area.slug === picked,
          onClick: () => onPick(area.slug),
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            onPick(area.slug)
          },
        }
        return (
          <g
            key={area.slug}
            data-over={share > 1 || undefined}
            data-none={area.score === null || undefined}
            data-picked={area.slug === picked || undefined}
            {...pick}
          >
            {onPick !== undefined && (
              <circle cx={text.x + text.side * 16} cy={y} r="30" fill="transparent" />
            )}
            <circle cx={dot.x} cy={dot.y} r="8" className="prism-halo" />
            <circle cx={dot.x} cy={dot.y} r="4" className="prism-dot" />
            <text x={text.x} y={y} textAnchor={anchor} className="prism-name">
              {area.name}
              {anchor === 'middle' && ' '}
              <tspan {...(anchor !== 'middle' && { x: text.x, dy: 15 })} className="prism-score">
                {score}
              </tspan>
            </text>
          </g>
        )
      })}
    </svg>
  )
}
