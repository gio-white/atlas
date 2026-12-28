import { type KeyboardEvent, useRef } from 'react'

import { shortDay, weekdayLabel } from '@/lib/dates'

/** One figure over the range, a day each: bars from zero, or a line over the band of your usual.
 * Pointing at a day reads it (`onPoint`); pressing it, or the arrow keys, shows it on the whole
 * page (`onPick`). */
export function DayPlot({
  days,
  values,
  look,
  stepOver = 2,
  usual = null,
  average = null,
  on,
  label,
  text,
  onPoint,
  onPick,
}: {
  days: string[]
  values: (number | null)[]
  look: 'bars' | 'line'
  /** Days without a reading the line runs over; after more it starts again. */
  stepOver?: number
  usual?: { low: number; high: number } | null
  average?: number | null
  on: number
  label: string
  text: (value: number | null) => string
  onPoint: (index: number | null) => void
  onPick: (index: number) => void
}) {
  const plot = useRef<HTMLDivElement>(null)
  const count = days.length
  const known = values.filter((value) => value !== null)
  const bars = look === 'bars'
  const ends = usual !== null && !bars ? [...known, usual.low, usual.high] : known
  const least = bars ? 0 : Math.min(...ends)
  const most = Math.max(...ends, least + (bars ? 1 : 0.1))
  const room = bars ? 0 : (most - least) * 0.12
  const y = (value: number) => ((most + room - value) / (most - least + 2 * room)) * 100
  const x = (index: number) => ((index + 0.5) / count) * 100

  function dayAt(clientX: number) {
    const box = plot.current?.getBoundingClientRect()
    if (box === undefined) return on
    return Math.max(0, Math.min(count - 1, Math.floor(((clientX - box.left) / box.width) * count)))
  }
  function onKey(event: KeyboardEvent) {
    const to = { ArrowLeft: on - 1, ArrowRight: on + 1, Home: 0, End: count - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    onPick(Math.max(0, Math.min(count - 1, to)))
  }

  let path = ''
  let before: number | null = null
  values.forEach((one, index) => {
    if (one === null) return
    const joined = before !== null && index - before - 1 <= stepOver
    const point = `${x(index).toFixed(2)} ${y(one).toFixed(2)}`
    // `h0` draws a dot, so a day on its own still shows.
    path += joined ? `L${point}` : `M${point}h0`
    before = index
  })
  const value = values[on]
  return (
    <div className="day-plot" data-look={look}>
      <div
        ref={plot}
        className="day-plot-area"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={on}
        aria-valuetext={`${shortDay(days[on])}: ${value === null ? 'no data' : text(value)}`}
        onPointerMove={(event) => event.pointerType === 'mouse' && onPoint(dayAt(event.clientX))}
        onPointerLeave={() => onPoint(null)}
        onClick={(event) => onPick(dayAt(event.clientX))}
        onKeyDown={onKey}
      >
        {bars ? (
          <>
            {values.map((one, index) => (
              <span
                key={days[index]}
                data-on={index === on || undefined}
                data-none={one === null || undefined}
              >
                <i style={{ height: one === null ? undefined : `${100 - y(one)}%` }} />
              </span>
            ))}
            {average !== null && <em style={{ top: `${y(average)}%` }} />}
          </>
        ) : (
          <>
            {usual !== null && (
              <b style={{ top: `${y(usual.high)}%`, height: `${y(usual.low) - y(usual.high)}%` }} />
            )}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={path} vectorEffect="non-scaling-stroke" />
            </svg>
            <u style={{ left: `${x(on)}%` }} />
            {value !== null && <s style={{ left: `${x(on)}%`, top: `${y(value)}%` }} />}
          </>
        )}
      </div>
      <p className="day-plot-days" aria-hidden>
        {count <= 7 ? (
          days.map((day, index) => (
            <span key={day} data-on={index === on || undefined}>
              {weekdayLabel(day).slice(0, 1)}
            </span>
          ))
        ) : (
          <>
            <span>{shortDay(days[0])}</span>
            <span>{shortDay(days[count - 1])}</span>
          </>
        )}
      </p>
    </div>
  )
}
