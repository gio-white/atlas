import { parseIsoDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

const WEEKDAYS = [
  { id: 'mon', letter: 'M' },
  { id: 'tue', letter: 'T' },
  { id: 'wed', letter: 'W' },
  { id: 'thu', letter: 'T' },
  { id: 'fri', letter: 'F' },
  { id: 'sat', letter: 'S' },
  { id: 'sun', letter: 'S' },
]

export interface MonthCell {
  key: string
  day: number | null
}

/**
 * The weeks of `today`'s month, Monday first, as day numbers with `null` for the days of the
 * months around it; always six rows, so the calendar keeps one height all year.
 */
export function monthGrid(today: string): { key: string; cells: MonthCell[] }[] {
  const date = parseIsoDate(today)
  const year = date.getFullYear()
  const month = date.getMonth()
  const lead = (new Date(year, month, 1).getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ]
  while (cells.length < 42) cells.push(null)
  return Array.from({ length: 6 }, (_, row) => ({
    key: `week-${row}`,
    cells: cells.slice(row * 7, row * 7 + 7).map((day, col) => ({ key: `day-${row}-${col}`, day })),
  }))
}

/** A small month beside the clock on Home, today marked in the accent. */
export function MiniMonth({ today, className }: { today: string; className?: string }) {
  const date = parseIsoDate(today)
  const day = date.getDate()
  const title = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <figure className={cn('flex flex-col gap-2', className)} aria-label={title}>
      <figcaption className="text-xs font-semibold tracking-wide text-muted uppercase">
        {title}
      </figcaption>
      <table className="border-separate border-spacing-0.5 text-center text-xs tabular-nums">
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday.id} scope="col" className="size-7 font-medium text-muted/70">
                {weekday.letter}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(today).map((week) => (
            <tr key={week.key}>
              {week.cells.map((cell) => (
                <td
                  key={cell.key}
                  aria-current={cell.day === day ? 'date' : undefined}
                  className={cn(
                    'size-7 rounded-full',
                    cell.day === day ? 'bg-accent-strong font-semibold text-white' : 'text-ink/80',
                  )}
                >
                  {cell.day}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
