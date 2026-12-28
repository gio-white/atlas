import { useState } from 'react'

import '@/components/prism/prism.css'
import { shortDay } from '@/lib/dates'
import { scoreText } from '@/lib/prism'
import { todayIso } from '@/lib/utils'

export type Series = {
  key: string
  name: string
  values: (number | null)[]
  /** `main` is in your colour, `index` in ink, `quiet` behind both. */
  look: 'main' | 'index' | 'quiet'
}

const DEPTH = { quiet: 0, index: 1, main: 2 }

/** The path through the days that have a score, with a gap where there is none. */
function pathOf(values: (number | null)[], x: (index: number) => number, y: (v: number) => number) {
  return values
    .map((value, index) => {
      if (value === null) return ''
      const starts = index === 0 || values[index - 1] === null
      return `${starts ? 'M' : 'L'}${x(index).toFixed(2)} ${y(value).toFixed(2)}`
    })
    .join('')
}

/** Scores over time: the one you look at in your colour, the others quiet behind it. Pointing at a
 * day lists what each had. */
export function Lines({
  days,
  series,
  height,
  label,
}: {
  days: string[]
  series: Series[]
  height: number
  label: string
}) {
  const [on, setOn] = useState<number | null>(null)
  const all = series.flatMap((one) => one.values).filter((value) => value !== null)
  if (all.length === 0)
    return <p className="prism-line">This fills in once there are scores to draw.</p>

  const low = Math.max(0, Math.floor((Math.min(...all, 98) - 2) / 10) * 10)
  const high = Math.ceil((Math.max(...all, 100) + 2) / 10) * 10
  const step = high - low > 50 ? 20 : 10
  const last = days.length - 1
  const x = (index: number) => (index / Math.max(1, last)) * 100
  const y = (value: number) => ((high - value) / (high - low)) * 100
  const grid = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, i) => low + i * step)
  const drawn = [...series].sort((a, b) => DEPTH[a.look] - DEPTH[b.look])
  const named = series.filter((one) => one.look !== 'quiet')
  return (
    <div className="lines">
      {named.length > 1 && (
        <p className="lines-key">
          {named.map((one) => (
            <span key={one.key} data-look={one.look}>
              <i aria-hidden />
              {one.name}
            </span>
          ))}
          {series.length > named.length && (
            <span>
              <i aria-hidden />
              Other areas
            </span>
          )}
        </p>
      )}
      <div
        className="lines-plot"
        style={{ height }}
        role="img"
        aria-label={label}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          const at = Math.round(((event.clientX - box.left) / box.width) * last)
          setOn(Math.max(0, Math.min(last, at)))
        }}
        onPointerLeave={() => setOn(null)}
      >
        {grid.map((value) => (
          <span
            key={value}
            className="lines-grid"
            data-full={value === 100 || undefined}
            style={{ top: `${y(value)}%` }}
          >
            <small>{value}</small>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {drawn.map((one) => (
            <path
              key={one.key}
              d={pathOf(one.values, x, y)}
              data-look={one.look}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {on !== null && on <= last && <Pointed {...{ days, series, on, y }} left={x(on)} />}
      </div>
      <p className="lines-days">
        <span>{shortDay(days[0])}</span>
        <span>{days[last] === todayIso() ? 'Today' : shortDay(days[last])}</span>
      </p>
    </div>
  )
}

/** The day under the pointer: a line, a dot on each named score, and every score in a small list. */
function Pointed({
  days,
  series,
  on,
  y,
  left,
}: {
  days: string[]
  series: Series[]
  on: number
  y: (value: number) => number
  left: number
}) {
  const sorted = [...series].sort((a, b) => (b.values[on] ?? 0) - (a.values[on] ?? 0))
  return (
    <>
      <span className="lines-cross" style={{ left: `${left}%` }} />
      {series.map((one) => {
        const value = one.values[on]
        if (one.look === 'quiet' || value === null) return null
        return (
          <span
            key={one.key}
            className="lines-dot"
            data-look={one.look}
            style={{ left: `${left}%`, top: `${y(value)}%` }}
          />
        )
      })}
      <div
        className="lines-tip"
        style={{ left: `${left}%`, translate: left > 60 ? 'calc(-100% - 12px)' : '12px' }}
      >
        <p>{shortDay(days[on])}</p>
        {sorted.map((one) => (
          <p key={one.key} data-look={one.look}>
            <i aria-hidden />
            {one.name}
            <b>{scoreText(one.values[on])}</b>
          </p>
        ))}
      </div>
    </>
  )
}
