import { Maximize2 } from 'lucide-react'
import { useRef } from 'react'

import { WEEKDAYS } from '@/lib/calendar'
import { formatDate, longDateLabel, parseIsoDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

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
 * a glossy amber bead; the day Home shows, when it is not today, is on the warm glass pill of a chosen tab. Pressing it
 * opens the large calendar: on the day you press, or on the day Home shows anywhere else.
 */
export function MiniMonth({
  today,
  shown = today,
  onOpen,
  className,
}: {
  today: string
  /** The day Home shows (its As of); its month is the one drawn. */
  shown?: string
  /** Opens the large calendar on a `YYYY-MM-DD` day, growing out of `pane`. */
  onOpen: (day: string, pane: DOMRect) => void
  className?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const date = parseIsoDate(shown)
  const year = date.getFullYear()
  const month = date.getMonth()
  const title = formatDate(date, { month: 'long', year: 'numeric' })
  const open = (day: string) => {
    if (ref.current !== null) onOpen(day, ref.current.getBoundingClientRect())
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the whole pane takes a press for convenience; its heading is the button for the keyboard
    <figure
      ref={ref}
      className={cn('group flex cursor-pointer flex-col gap-3', className)}
      aria-label={title}
      onClick={() => open(shown)}
    >
      <figcaption>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Open the calendar, ${title}`}
          onClick={(event) => {
            event.stopPropagation()
            open(shown)
          }}
          className="flex w-full items-center justify-between gap-3 rounded-lg text-xs font-semibold tracking-[0.14em] text-ink/70 uppercase group-hover:text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        >
          {title}
          <Maximize2 className="size-4 text-muted group-hover:text-ink" aria-hidden />
        </button>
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
                return (
                  <td key={cell.key} className="h-8 p-0">
                    <button
                      type="button"
                      aria-current={isToday ? 'date' : undefined}
                      aria-label={longDateLabel(iso)}
                      onClick={(event) => {
                        event.stopPropagation()
                        open(iso)
                      }}
                      className={cn(
                        'hero-day inline-flex size-8 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none',
                        isToday ? 'bead hero-today' : 'text-ink/85 hover:bg-ink/10 hover:text-ink',
                        iso === shown && !isToday && 'glass-pill cal-picked text-[var(--pill-ink)]',
                      )}
                    >
                      {cell.day}
                    </button>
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
