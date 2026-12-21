import { longDateLabel, parseIsoDate } from '@/lib/dates'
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

function isoOf(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Home's month, in its own glass panel: the month of the day Home shows, Monday first. Today is
 * a glossy amber bead; the day Home shows, when it is not today, has a soft ring. Press a day to
 * see Home as of that day (today goes back to today), as the date under the clock does.
 */
export function MiniMonth({
  today,
  shown = today,
  onPick,
  className,
}: {
  today: string
  /** The day Home shows (its As of); its month is the one drawn. */
  shown?: string
  /** Called with a `YYYY-MM-DD` day, or `''` for today. Without it the days are not pressable. */
  onPick?: (value: string) => void
  className?: string
}) {
  const date = parseIsoDate(shown)
  const year = date.getFullYear()
  const month = date.getMonth()
  const title = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <figure className={cn('flex flex-col gap-3', className)} aria-label={title}>
      <figcaption className="text-xs font-semibold tracking-[0.14em] text-ink/70 uppercase">
        {title}
      </figcaption>
      <table className="w-full table-fixed border-separate border-spacing-y-0.5 text-center text-sm tabular-nums">
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday.id} scope="col" className="h-7 text-xs font-medium text-muted">
                {weekday.letter}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(shown).map((week) => (
            <tr key={week.key}>
              {week.cells.map((cell) => {
                if (cell.day === null) return <td key={cell.key} className="h-8" />
                const iso = isoOf(year, month, cell.day)
                const isToday = iso === today
                const isShown = iso === shown && !isToday
                const label = cn(
                  'inline-flex size-8 items-center justify-center rounded-full',
                  isToday ? 'glass-bead font-semibold text-white' : 'text-ink/85',
                  isShown && 'ring-1 ring-ink/40',
                )
                return (
                  <td key={cell.key} className="h-8 p-0">
                    {onPick === undefined ? (
                      <span aria-current={isToday ? 'date' : undefined} className={label}>
                        {cell.day}
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-current={isToday ? 'date' : undefined}
                        aria-pressed={iso === shown}
                        aria-label={longDateLabel(iso)}
                        onClick={() => onPick(isToday ? '' : iso)}
                        className={cn(
                          label,
                          'hero-day focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                          !isToday && 'hover:bg-ink/10 hover:text-ink',
                        )}
                      >
                        {cell.day}
                      </button>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
