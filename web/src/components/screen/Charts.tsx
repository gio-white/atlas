import { ShareBars } from '@/components/stats/Bars'
import type { ScreenDayBar, ScreenJudgment } from '@/lib/api'
import { shortDateLabel, weekdayLabel } from '@/lib/dates'
import { formatMinutes } from '@/lib/format'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

export const JUDGMENT_LABEL: Record<ScreenJudgment, string> = {
  useful: 'Good',
  waste: 'Bad',
  neutral: 'Neutral',
}

const JUDGMENT_FILL: Record<ScreenJudgment, string> = {
  useful: 'fill-data-good',
  waste: 'fill-data-bad',
  neutral: 'fill-data-neutral',
}

export const JUDGMENT_BG: Record<ScreenJudgment, string> = {
  useful: 'bg-data-good',
  waste: 'bg-data-bad',
  neutral: 'bg-data-neutral',
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOURS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
] as const

const BAND_LABEL = { good: 'Good', ok: 'OK', poor: 'Poor' } as const

export function ScoreRing({
  score,
  band,
}: {
  score: number | null
  band: 'good' | 'ok' | 'poor' | null
}) {
  const pct = score === null ? 0 : Math.min(100, Math.max(0, score))
  const radius = 42
  const circ = 2 * Math.PI * radius
  const offset = circ * (1 - pct / 100)
  const stroke = band === 'good' ? 'stroke-good' : band === 'ok' ? 'stroke-muted' : 'stroke-bad'
  return (
    <div className="relative size-28">
      <svg viewBox="0 0 100 100" className="size-28 -rotate-90" role="img" aria-label="Score">
        <title>Score</title>
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          className="stroke-[var(--quiet-fill-hover)]"
          strokeWidth="10"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          className={score === null ? 'stroke-[var(--quiet-fill-hover)]' : stroke}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <p className="font-display text-3xl font-semibold leading-none">
          {score === null ? '—' : score}
        </p>
        <p className="mt-1 text-2xs text-muted">{band === null ? 'No score' : BAND_LABEL[band]}</p>
      </div>
    </div>
  )
}

const BAR_AXIS = 34
const BAR_FOOT = 16
const BAR_TOP = 8

/** Step between y-axis ticks so a chart gets three to five gridlines. */
export function minuteTicks(max: number): number[] {
  const steps = [15, 30, 60, 120, 180, 240, 360, 480, 720]
  const step = steps.find((candidate) => max / candidate <= 4) ?? 720
  const top = Math.max(step, Math.ceil(max / step) * step)
  const ticks: number[] = []
  for (let tick = 0; tick <= top; tick += step) ticks.push(tick)
  return ticks
}

function barLabel(date: string, index: number, count: number): string | null {
  if (count <= 7) return weekdayLabel(date)
  return (count - 1 - index) % 5 === 0 ? String(Number(date.slice(8))) : null
}

export function StackedJudgmentBars({
  days,
  now,
}: {
  days: ScreenDayBar[] /** The day shown, whose name stands out. */
  now: string
}) {
  const ticks = minuteTicks(Math.max(...days.map((day) => day.total), 1))
  const max = ticks.at(-1) ?? 60
  // Drawn at about the size it shows at, so its labels keep their size on a phone.
  const wide = useMediaQuery('(min-width: 768px)')
  const wider = useMediaQuery('(min-width: 1024px)')
  const width = wider ? 860 : wide ? 640 : 320
  const height = wider ? 230 : 180
  const plot = height - BAR_FOOT - BAR_TOP
  const column = (width - BAR_AXIS) / Math.max(1, days.length)
  const barWidth = Math.min(40, column * 0.7)
  const h = (minutes: number) => (minutes / max) * plot
  const base = BAR_TOP + plot
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label="Daily screen time"
    >
      <title>Daily screen time</title>
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={BAR_AXIS}
            x2={width}
            y1={base - h(tick)}
            y2={base - h(tick)}
            className="stroke-line"
            strokeWidth="1"
          />
          <text
            x="0"
            y={base - h(tick)}
            dominantBaseline="middle"
            className="fill-muted text-2xs tabular-nums"
          >
            {formatMinutes(tick)}
          </text>
        </g>
      ))}
      {days.map((day, index) => {
        const cx = BAR_AXIS + column * index + column / 2
        const x = cx - barWidth / 2
        const label = barLabel(day.date, index, days.length)
        const stack = [
          { key: 'useful', minutes: day.useful, fill: JUDGMENT_FILL.useful },
          { key: 'neutral', minutes: day.neutral, fill: JUDGMENT_FILL.neutral },
          { key: 'waste', minutes: day.waste, fill: JUDGMENT_FILL.waste },
        ]
        let top = base
        return (
          <g key={day.date}>
            <title>
              {shortDateLabel(day.date)} · {formatMinutes(day.total)}
              {` (Good ${formatMinutes(day.useful)}, Neutral ${formatMinutes(day.neutral)}, Bad ${formatMinutes(day.waste)})`}
            </title>
            {stack.map((part) => {
              const partHeight = h(part.minutes)
              top -= partHeight
              return partHeight <= 0 ? null : (
                <rect
                  key={part.key}
                  x={x}
                  y={top}
                  width={barWidth}
                  height={partHeight}
                  className={part.fill}
                />
              )
            })}
            {label !== null && (
              <text
                x={cx}
                y={height - 2}
                textAnchor="middle"
                className={cn('text-2xs', day.date === now ? 'fill-ink' : 'fill-muted')}
              >
                {label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/**
 * This period (solid) against the one before (dashed), day by day. One day has no line to draw,
 * so it is two bars.
 */
export function Comparison({
  points,
  previousLabel,
}: {
  points: { current: number; previous: number }[]
  previousLabel: string
}) {
  const [only] = points
  if (points.length <= 1) {
    const rows = [
      { slug: 'now', name: 'So far', value: only?.current ?? 0, bar: 'bg-cyan' },
      {
        slug: 'before',
        name: capitalised(previousLabel),
        value: only?.previous ?? 0,
        bar: 'bg-data-neutral',
      },
    ]
    return (
      <ShareBars
        label="This period against the one before"
        empty=""
        rows={rows.map((row) => ({ ...row, text: formatMinutes(row.value) }))}
      />
    )
  }
  const width = 560
  const height = 120
  const max = Math.max(...points.flatMap((point) => [point.current, point.previous]), 1)
  const toPoints = (values: number[]) =>
    values
      .map((value, index) => {
        const x = (index / (values.length - 1)) * width
        const y = height - (value / max) * (height - 8) - 4
        return `${x},${y}`
      })
      .join(' ')
  return (
    <div className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label="This period against the one before"
      >
        <title>This period against the one before</title>
        <polyline
          fill="none"
          stroke="currentColor"
          className="text-muted"
          strokeWidth="2"
          strokeDasharray="4 4"
          points={toPoints(points.map((point) => point.previous))}
        />
        <polyline
          fill="none"
          stroke="currentColor"
          className="text-cyan"
          strokeWidth="2.5"
          points={toPoints(points.map((point) => point.current))}
        />
      </svg>
      <ul className="flex gap-4 text-xs text-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-t-2 border-cyan" />
          Now
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-t-2 border-muted border-dashed" />
          {capitalised(previousLabel)}
        </li>
      </ul>
    </div>
  )
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function HourHeatmap({
  hours,
  period,
}: {
  hours: number[][]
  period: 'day' | 'week' | 'month'
}) {
  const max = Math.max(...hours.flat(), 1)
  const labels =
    period === 'day' ? ['Day'] : period === 'week' ? WEEKDAYS : WEEKDAYS.map((day) => `${day} avg`)
  return (
    <div className="overflow-x-auto">
      <div
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `3.5rem repeat(24, minmax(0.5rem, 1fr))` }}
        role="img"
        aria-label="Hour heatmap"
      >
        <span />
        {HOURS.map((hour) => (
          <span key={`h${hour}`} className="text-center text-2xs text-muted">
            {hour % 3 === 0 ? hour : ''}
          </span>
        ))}
        {hours.map((row, rowIndex) => {
          const label = labels[rowIndex] ?? WEEKDAYS[rowIndex] ?? 'row'
          return (
            <div key={label} className="contents">
              <span className="truncate text-2xs text-muted">{label}</span>
              {HOURS.map((hour) => {
                const value = row[hour] ?? 0
                return (
                  <span
                    key={`${label}-h${hour}`}
                    className="aspect-square rounded-[2px] bg-cyan"
                    style={{ opacity: value <= 0 ? 0.08 : 0.2 + (value / max) * 0.8 }}
                    title={`${label} ${hour}:00 · ${Math.round(value)}m`}
                  />
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
