import { cn } from '@/lib/utils'

export type BarPart = { key: string; value: number; className: string }

export type DayBar = {
  day: string
  /** "Mon" */
  name: string
  /** What the bar says, for a pointer and a screen reader: "Mon: 6h 40m". */
  label: string
  /** Drawn from the bottom up; empty when the day has no data or is still to come. */
  parts: BarPart[]
}

/** A week as seven small bars on one scale. A day without data keeps its place as a short stub. */
export function DayBars({
  days,
  max,
  label,
}: {
  days: DayBar[]
  /** The value of a full bar; the week's highest when left out. */
  max?: number
  label: string
}) {
  const total = (bar: DayBar) => bar.parts.reduce((sum, part) => sum + part.value, 0)
  const top = max ?? Math.max(1, ...days.map(total))
  return (
    <ul aria-label={label} className="grid grid-cols-7 gap-1.5">
      {days.map((bar) => (
        <li key={bar.day} title={bar.label} className="flex flex-col items-center gap-1.5">
          <span className="sr-only">{bar.label}</span>
          <span aria-hidden className="flex h-16 w-full max-w-7 flex-col justify-end">
            {total(bar) <= 0 ? (
              <span className="h-1 rounded-full bg-[var(--quiet-fill)]" />
            ) : (
              <span
                className="flex min-h-1 flex-col-reverse overflow-hidden rounded-md"
                style={{ height: `${Math.min(1, total(bar) / top) * 100}%` }}
              >
                {bar.parts.map((part) => (
                  <span
                    key={part.key}
                    className={part.className}
                    style={{ flexGrow: part.value, flexBasis: 0 }}
                  />
                ))}
              </span>
            )}
          </span>
          <span aria-hidden className="text-2xs text-muted">
            {bar.name}
          </span>
        </li>
      ))}
    </ul>
  )
}

export type ShareRow = {
  slug: string
  name: string
  /** What the row amounts to, as text: "2h 10m", "3". */
  text: string
  value: number
  /** A quiet word after the figure: a category, a judgment. */
  detail?: string
  /** The bar's colour, a `bg-…` class. */
  bar: string
}

/** Shares of a whole as named bars, longest first, each drawn against the longest one. */
export function ShareBars({
  rows,
  label,
  empty,
}: {
  rows: ShareRow[]
  label: string
  empty: string
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>
  const top = Math.max(1, ...rows.map((row) => row.value))
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.slug} className="flex flex-col gap-1.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-ink">{row.name}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums">
              {row.detail !== undefined && `${row.detail} · `}
              <span className="text-ink">{row.text}</span>
            </span>
          </div>
          <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-[var(--quiet-fill)]">
            <span
              className={cn('block h-full rounded-full', row.bar)}
              style={{ width: `${(row.value / top) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  )
}
