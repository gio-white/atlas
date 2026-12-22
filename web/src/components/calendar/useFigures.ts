import { useEffect, useState } from 'react'

import { type DayFigures, getDays } from '@/lib/api'
import { type CalendarView, daysToLoad } from '@/lib/calendar'
import { viewKey } from '@/lib/pageViews'
import { keepView, peekView } from '@/lib/viewCache'

/** Every day read since the calendar opened, by day; the shown span is read again each time. */
export function useFigures(view: CalendarView, month: string) {
  const [figures, setFigures] = useState<ReadonlyMap<string, DayFigures>>(new Map())
  const [failed, setFailed] = useState(false)
  const { start, end } = daysToLoad(view, month)
  useEffect(() => {
    let cancelled = false
    const add = (rows: DayFigures[]) =>
      setFigures((before) => {
        const next = new Map(before)
        for (const row of rows) next.set(row.day, row)
        return next
      })
    const key = viewKey.days(start, end)
    const kept = peekView<DayFigures[]>(key)
    if (kept !== null) add(kept)
    getDays(start, end)
      .then((rows) => {
        keepView(key, rows)
        if (cancelled) return
        add(rows)
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [start, end])
  return { figures, failed }
}
