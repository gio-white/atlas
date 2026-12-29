import '@/components/prism/prism.css'
import { FocusShape, FocusSplit } from '@/components/prism/Focus'
import type { Season } from '@/lib/api'

/** More lines than this would run into each other. */
const MOST_LINES = 90
/** Where the lines start and end, from the ring's middle in a square of 100. */
const INNER = 39
const OUTER = 46
const NOW_OUTER = 48.5

/** The season's days as lines round a ring, clockwise from the top, with those left in the middle. */
function TimeRing({ season }: { season: Season }) {
  const { day, days_left: left } = season
  const length = day + left
  const lines = Math.min(length, MOST_LINES)
  const now = Math.floor(((day - 1) / length) * lines)
  const line = (index: number, outer = OUTER) => {
    const angle = ((index + 0.5) / lines) * Math.PI * 2 - Math.PI / 2
    const at = (out: number) =>
      `${(50 + Math.cos(angle) * out).toFixed(2)} ${(50 + Math.sin(angle) * out).toFixed(2)}`
    return `M${at(INNER)}L${at(outer)}`
  }
  const all = Array.from({ length: lines }, (_, index) => index)
  const words = left === 0 ? 'Last day' : left === 1 ? 'day left' : 'days left'
  return (
    <div className="time-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path
          d={all
            .slice(0, now)
            .map((one) => line(one))
            .join('')}
        />
        <path
          data-left
          d={all
            .slice(now + 1)
            .map((one) => line(one))
            .join('')}
        />
        <path data-now d={line(now, NOW_OUTER)} />
      </svg>
      <p>
        {left > 0 && <strong>{left}</strong>} {words}
      </p>
    </div>
  )
}

/** The running season at a glance: a ring for its time and a bar for its focus, so the two are never
 * taken for one chart. `order` (the areas' slugs) adds the focus as a figure. */
export function SeasonParts({ season, order }: { season: Season; order?: string[] }) {
  return (
    <div className="season-parts">
      <TimeRing season={season} />
      {order !== undefined && <FocusShape focus={season.focus} order={order} />}
      <div className="season-focus">
        <p>Focus</p>
        <FocusSplit focus={season.focus} />
      </div>
    </div>
  )
}
