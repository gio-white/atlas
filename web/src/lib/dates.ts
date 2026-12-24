const formatters = new Map<string, Intl.DateTimeFormat>()

/** `date.toLocaleDateString('en-GB', options)`, keeping each formatter: making one costs far more
 * than using it, and a page writes hundreds of dates. */
export function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options)
  let formatter = formatters.get(key)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', options)
    formatters.set(key, formatter)
  }
  return formatter.format(date)
}

export function parseIsoDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function weekdayLabel(isoDate: string): string {
  return formatDate(parseIsoDate(isoDate), { weekday: 'short' })
}

export function longDateLabel(isoDate: string): string {
  return formatDate(parseIsoDate(isoDate), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export function shortDateLabel(isoDate: string): string {
  return formatDate(parseIsoDate(isoDate), { day: 'numeric', month: 'short' })
}

export function shiftPeriodDate(
  isoDate: string,
  period: 'day' | 'week' | 'month',
  delta: number,
): string {
  const date = parseIsoDate(isoDate)
  if (period === 'day') date.setDate(date.getDate() + delta)
  else if (period === 'week') date.setDate(date.getDate() + delta * 7)
  else {
    const day = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + delta)
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(day, last))
  }
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** "Mon 21 Dec": how the app writes a day (decision 0027). */
export function shortDay(isoDate: string): string {
  return `${weekdayLabel(isoDate)} ${shortDateLabel(isoDate)}`
}

/** "7 Nov 2026": a date whose year matters. */
export function dayLabel(isoDate: string): string {
  return formatDate(parseIsoDate(isoDate), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
