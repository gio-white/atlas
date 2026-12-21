import type { Period } from '@/lib/api'
import { parseIsoDate, shortDay } from '@/lib/dates'
import { weekLabel, weekStart } from '@/lib/timeBlocks'

export const PERIODS: { id: Period; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
]

/** The `?period=` a stats page shows; a week when there is none. */
export function parsePeriod(raw: string | null): Period {
  return raw === 'day' || raw === 'month' ? raw : 'week'
}

/** The whole period holding a day: "Mon 21 Dec", "21–27 Dec 2026", or "December 2026". */
export function periodLabel(isoDate: string, period: Period): string {
  if (period === 'day') return shortDay(isoDate)
  if (period === 'week') return weekLabel(weekStart(isoDate))
  return parseIsoDate(isoDate).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}
